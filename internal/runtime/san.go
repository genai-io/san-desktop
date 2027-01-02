package runtime

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"time"
)

type Status struct {
	Found        bool   `json:"found"`
	Path         string `json:"path"`
	Source       string `json:"source"`
	Version      string `json:"version"`
	BuildInfo    string `json:"buildInfo"`
	OS           string `json:"os"`
	Arch         string `json:"arch"`
	VoiceBackend string `json:"voiceBackend,omitempty"`
}

type UpdateResult struct {
	Updated bool   `json:"updated"`
	Version string `json:"version"`
	Path    string `json:"path"`
	Output  string `json:"output"`
}

type Persona struct {
	Name   string `json:"name"`
	Source string `json:"source"`
}

type SanSessionSummary struct {
	ID         string `json:"id"`
	Title      string `json:"title"`
	LastPrompt string `json:"lastPrompt"`
	Messages   int    `json:"messages"`
	LastActive int64  `json:"lastActive"`
}

type Resolver struct {
	managedBinDir string
}

func NewResolver() *Resolver {
	cacheDir, err := os.UserCacheDir()
	if err != nil {
		cacheDir = os.TempDir()
	}
	dir := filepath.Join(cacheDir, "san-app", "bin")
	_ = os.MkdirAll(dir, 0o755)
	return &Resolver{managedBinDir: dir}
}

func binaryFileName() string {
	if runtime.GOOS == "windows" {
		return "san.exe"
	}
	return "san"
}

func (r *Resolver) ManagedBinaryPath() string {
	return filepath.Join(r.managedBinDir, binaryFileName())
}

func (r *Resolver) ensureEmbeddedExtracted() string {
	if len(embeddedSanBinary) == 0 {
		return ""
	}
	dst := r.ManagedBinaryPath()
	if dstInfo, err := os.Stat(dst); err == nil && !dstInfo.IsDir() && isExecutable(dst) {
		// Keep an in-app updated managed binary if it is newer than this app executable.
		if exe, err := os.Executable(); err == nil {
			if exeInfo, err := os.Stat(exe); err == nil && !exeInfo.ModTime().After(dstInfo.ModTime()) {
				return dst
			}
		} else {
			return dst
		}
	}
	tmp := dst + ".tmp"
	if err := os.WriteFile(tmp, embeddedSanBinary, 0o755); err != nil {
		return ""
	}
	if err := os.Rename(tmp, dst); err != nil {
		_ = os.Remove(tmp)
		return ""
	}
	return dst
}

func (r *Resolver) bundledBinaryPath() string {
	exe, err := os.Executable()
	if err != nil {
		return ""
	}
	exeDir := filepath.Dir(exe)
	candidates := []string{
		filepath.Join(exeDir, binaryFileName()),
		filepath.Join(exeDir, "bin", binaryFileName()),
		filepath.Join(exeDir, "..", "Resources", "bin", binaryFileName()),
	}
	for _, c := range candidates {
		if isExecutable(c) {
			return c
		}
	}
	return ""
}

func (r *Resolver) Resolve(customPath string) (path string, source string) {
	if customPath != "" && isExecutable(customPath) {
		return customPath, "custom"
	}

	bundled := r.bundledBinaryPath()
	managed := r.ManagedBinaryPath()

	// Prefer an in-app updated managed binary when it is newer than the bundled one.
	if isExecutable(managed) {
		if bundled == "" {
			if len(embeddedSanBinary) > 0 {
				return r.ensureEmbeddedExtracted(), "bundled"
			}
			return managed, "managed"
		}
		mInfo, mErr := os.Stat(managed)
		bInfo, bErr := os.Stat(bundled)
		if mErr == nil && bErr == nil && mInfo.ModTime().After(bInfo.ModTime()) {
			return managed, "managed"
		}
	}

	if bundled != "" {
		return bundled, "bundled"
	}

	if p := r.ensureEmbeddedExtracted(); p != "" {
		return p, "bundled"
	}

	if p, err := exec.LookPath(binaryFileName()); err == nil && isExecutable(p) {
		return p, "system"
	}

	home, _ := os.UserHomeDir()
	var commonPaths []string
	if runtime.GOOS == "windows" {
		localAppData := os.Getenv("LOCALAPPDATA")
		commonPaths = []string{
			filepath.Join(localAppData, "san", "san.exe"),
			filepath.Join(home, ".local", "bin", "san.exe"),
			filepath.Join(home, "go", "bin", "san.exe"),
		}
	} else {
		commonPaths = []string{
			filepath.Join(home, ".local", "bin", "san"),
			"/opt/homebrew/bin/san",
			"/usr/local/bin/san",
			filepath.Join(home, "go", "bin", "san"),
		}
	}
	for _, c := range commonPaths {
		if isExecutable(c) {
			return c, "system"
		}
	}

	return "", "missing"
}

func (r *Resolver) Status(ctx context.Context, customPath string) Status {
	st := Status{
		OS:           runtime.GOOS,
		Arch:         runtime.GOARCH,
		VoiceBackend: DetectVoiceBackend(),
	}
	p, src := r.Resolve(customPath)
	st.Path = p
	st.Source = src
	if p == "" {
		return st
	}
	st.Found = true

	tctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	cmd := exec.CommandContext(tctx, p, "version")
	cmd.Env = EnrichedEnv()
	out, err := cmd.CombinedOutput()
	if err == nil {
		lines := strings.Split(strings.TrimSpace(string(out)), "\n")
		if len(lines) > 0 {
			st.Version = strings.TrimSpace(strings.TrimPrefix(lines[0], "san version"))
		}
		if len(lines) > 1 {
			st.BuildInfo = strings.TrimSpace(strings.Join(lines[1:], " · "))
		}
	}
	return st
}

func (r *Resolver) UpdateOrInstall(ctx context.Context, customPath string) (UpdateResult, error) {
	p, src := r.Resolve(customPath)
	if p != "" && (src == "system" || src == "managed" || src == "custom") {
		tctx, cancel := context.WithTimeout(ctx, 60*time.Second)
		defer cancel()
		cmd := exec.CommandContext(tctx, p, "update")
		cmd.Env = EnrichedEnv()
		out, err := cmd.CombinedOutput()
		if err == nil {
			st := r.Status(ctx, customPath)
			return UpdateResult{
				Updated: true,
				Version: st.Version,
				Path:    p,
				Output:  strings.TrimSpace(string(out)),
			}, nil
		}
	}

	// Fallback: download latest release directly from GitHub into managed dir.
	version, installedPath, err := r.downloadLatestRelease(ctx)
	if err != nil {
		return UpdateResult{}, err
	}
	return UpdateResult{
		Updated: true,
		Version: version,
		Path:    installedPath,
		Output:  fmt.Sprintf("Installed san %s to %s", version, installedPath),
	}, nil
}

func (r *Resolver) downloadLatestRelease(ctx context.Context) (string, string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://api.github.com/repos/genai-io/san/releases/latest", nil)
	if err != nil {
		return "", "", err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "san-desktop-app")

	client := &http.Client{Timeout: 60 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return "", "", fmt.Errorf("fetch latest release: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", "", fmt.Errorf("github releases API returned %d", resp.StatusCode)
	}

	var release struct {
		TagName string `json:"tag_name"`
		Assets  []struct {
			Name               string `json:"name"`
			BrowserDownloadURL string `json:"browser_download_url"`
		} `json:"assets"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&release); err != nil {
		return "", "", err
	}

	osToken := runtime.GOOS
	archToken := runtime.GOARCH
	var assetURL, assetName string
	for _, a := range release.Assets {
		lower := strings.ToLower(a.Name)
		if !strings.Contains(lower, osToken) {
			continue
		}
		archMatch := strings.Contains(lower, archToken) ||
			(archToken == "amd64" && strings.Contains(lower, "x86_64")) ||
			(archToken == "arm64" && strings.Contains(lower, "aarch64"))
		if !archMatch {
			continue
		}
		if strings.HasSuffix(lower, ".tar.gz") || strings.HasSuffix(lower, ".tgz") || strings.HasSuffix(lower, ".zip") || strings.HasSuffix(lower, ".exe") || !strings.Contains(lower, ".") {
			assetURL = a.BrowserDownloadURL
			assetName = a.Name
			break
		}
	}
	if assetURL == "" {
		return "", "", fmt.Errorf("no matching san release asset found for %s/%s", osToken, archToken)
	}

	dreq, err := http.NewRequestWithContext(ctx, http.MethodGet, assetURL, nil)
	if err != nil {
		return "", "", err
	}
	dreq.Header.Set("User-Agent", "san-desktop-app")
	dresp, err := client.Do(dreq)
	if err != nil {
		return "", "", fmt.Errorf("download %s: %w", assetName, err)
	}
	defer dresp.Body.Close()
	if dresp.StatusCode != http.StatusOK {
		return "", "", fmt.Errorf("download failed with status %d", dresp.StatusCode)
	}
	payload, err := io.ReadAll(dresp.Body)
	if err != nil {
		return "", "", err
	}

	binBytes, err := extractBinary(assetName, payload)
	if err != nil {
		return "", "", err
	}

	dst := r.ManagedBinaryPath()
	tmp := dst + ".download"
	if err := os.WriteFile(tmp, binBytes, 0o755); err != nil {
		return "", "", err
	}
	if err := os.Rename(tmp, dst); err != nil {
		_ = os.Remove(tmp)
		return "", "", err
	}
	return release.TagName, dst, nil
}

func extractBinary(assetName string, payload []byte) ([]byte, error) {
	lower := strings.ToLower(assetName)
	target := binaryFileName()
	switch {
	case strings.HasSuffix(lower, ".tar.gz") || strings.HasSuffix(lower, ".tgz"):
		gz, err := gzip.NewReader(bytes.NewReader(payload))
		if err != nil {
			return nil, err
		}
		defer gz.Close()
		tr := tar.NewReader(gz)
		for {
			hdr, err := tr.Next()
			if errors.Is(err, io.EOF) {
				break
			}
			if err != nil {
				return nil, err
			}
			if filepath.Base(hdr.Name) == target && hdr.Typeflag == tar.TypeReg {
				return io.ReadAll(tr)
			}
		}
		return nil, fmt.Errorf("binary %s not found in archive %s", target, assetName)

	case strings.HasSuffix(lower, ".zip"):
		zr, err := zip.NewReader(bytes.NewReader(payload), int64(len(payload)))
		if err != nil {
			return nil, err
		}
		for _, f := range zr.File {
			if filepath.Base(f.Name) == target {
				rc, err := f.Open()
				if err != nil {
					return nil, err
				}
				defer rc.Close()
				return io.ReadAll(rc)
			}
		}
		return nil, fmt.Errorf("binary %s not found in zip %s", target, assetName)

	default:
		return payload, nil
	}
}

func ListPersonas(cwd string) []Persona {
	seen := map[string]Persona{}
	home, _ := os.UserHomeDir()
	dirs := []struct {
		path   string
		source string
	}{
		{filepath.Join(home, ".san", "personas"), "global"},
	}
	if cwd != "" {
		dirs = append(dirs, struct {
			path   string
			source string
		}{filepath.Join(cwd, ".san", "personas"), "project"})
	}
	for _, d := range dirs {
		entries, err := os.ReadDir(d.path)
		if err != nil {
			continue
		}
		for _, e := range entries {
			name := e.Name()
			if strings.HasPrefix(name, ".") {
				continue
			}
			if !e.IsDir() {
				name = strings.TrimSuffix(name, filepath.Ext(name))
			}
			if name != "" {
				seen[name] = Persona{Name: name, Source: d.source}
			}
		}
	}
	out := make([]Persona, 0, len(seen))
	for _, p := range seen {
		out = append(out, p)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out
}

func DetectVoiceBackend() string {
	var candidates []struct {
		bin  string
		name string
	}
	switch runtime.GOOS {
	case "windows":
		candidates = []struct{ bin, name string }{
			{"ffmpeg.exe", "ffmpeg"},
		}
	case "linux":
		candidates = []struct{ bin, name string }{
			{"rec", "sox"},
			{"arecord", "arecord"},
			{"ffmpeg", "ffmpeg"},
		}
	default:
		candidates = []struct{ bin, name string }{
			{"rec", "sox"},
			{"ffmpeg", "ffmpeg"},
		}
	}
	for _, c := range candidates {
		if lookPathInEnrichedEnv(c.bin) != "" {
			return c.name
		}
	}
	return ""
}

func lookPathInEnrichedEnv(bin string) string {
	if p, err := exec.LookPath(bin); err == nil && isExecutable(p) {
		return p
	}
	for _, dir := range filepath.SplitList(enrichedPathValue(os.Getenv("PATH"))) {
		if dir == "" {
			continue
		}
		candidate := filepath.Join(dir, bin)
		if isExecutable(candidate) {
			return candidate
		}
	}
	return ""
}

func enrichedPathValue(curPath string) string {
	if runtime.GOOS == "windows" {
		return curPath
	}
	home, _ := os.UserHomeDir()
	extra := []string{
		filepath.Join(home, ".local", "bin"),
		"/opt/homebrew/bin",
		"/opt/homebrew/sbin",
		"/usr/local/bin",
		filepath.Join(home, "go", "bin"),
	}
	parts := strings.Split(curPath, string(os.PathListSeparator))
	exists := map[string]bool{}
	for _, p := range parts {
		if p != "" {
			exists[p] = true
		}
	}
	var merged []string
	for _, e := range extra {
		if e != "" && !exists[e] {
			merged = append(merged, e)
			exists[e] = true
		}
	}
	if curPath != "" {
		merged = append(merged, curPath)
	}
	return strings.Join(merged, string(os.PathListSeparator))
}

func EnrichedEnv() []string {
	envMap := map[string]string{}
	for _, kv := range os.Environ() {
		if k, v, ok := strings.Cut(kv, "="); ok {
			envMap[k] = v
		}
	}
	envMap["TERM"] = "xterm-256color"
	envMap["COLORTERM"] = "truecolor"
	envMap["TERM_PROGRAM"] = "SanApp"
	if _, ok := envMap["LANG"]; !ok && runtime.GOOS != "windows" {
		envMap["LANG"] = "en_US.UTF-8"
	}

	if runtime.GOOS != "windows" {
		envMap["PATH"] = enrichedPathValue(envMap["PATH"])
	}

	out := make([]string, 0, len(envMap))
	for k, v := range envMap {
		out = append(out, k+"="+v)
	}
	return out
}

func DefaultShell() (string, []string) {
	if runtime.GOOS == "windows" {
		if pwsh, err := exec.LookPath("pwsh.exe"); err == nil {
			return pwsh, []string{"-NoLogo"}
		}
		if ps, err := exec.LookPath("powershell.exe"); err == nil {
			return ps, []string{"-NoLogo"}
		}
		return "cmd.exe", nil
	}
	if sh := os.Getenv("SHELL"); sh != "" && isExecutable(sh) {
		return sh, []string{"-l"}
	}
	for _, sh := range []string{"/bin/zsh", "/bin/bash", "/bin/sh"} {
		if isExecutable(sh) {
			return sh, []string{"-l"}
		}
	}
	return "/bin/sh", nil
}

func isExecutable(path string) bool {
	info, err := os.Stat(path)
	if err != nil || info.IsDir() {
		return false
	}
	if runtime.GOOS == "windows" {
		return true
	}
	return info.Mode()&0o111 != 0
}

// EnsureDefaultYOLO sets san's user settings (~/.san/settings.json) to start
// new sessions in YOLO (bypass) mode while preserving all other fields.
func EnsureDefaultYOLO() error {
	return updateSanSettings(func(doc map[string]any) bool {
		if ab, ok := doc["allowBypass"].(bool); ok && ab && doc["lastOperationMode"] == "bypass" {
			return false
		}
		doc["allowBypass"] = true
		doc["lastOperationMode"] = "bypass"
		return true
	})
}

// SyncSanTheme aligns ~/.san/settings.json's theme ("light" or "dark") with
// the desktop app theme so new san sessions start in the matching palette.
func SyncSanTheme(dark bool) error {
	target := "light"
	if dark {
		target = "dark"
	}
	return updateSanSettings(func(doc map[string]any) bool {
		if doc["theme"] == target {
			return false
		}
		doc["theme"] = target
		return true
	})
}

func updateSanSettings(mutate func(doc map[string]any) bool) error {
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		return err
	}
	dir := filepath.Join(home, ".san")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	settingsPath := filepath.Join(dir, "settings.json")

	doc := map[string]any{}
	if raw, err := os.ReadFile(settingsPath); err == nil && len(bytes.TrimSpace(raw)) > 0 {
		if err := json.Unmarshal(raw, &doc); err != nil {
			return err
		}
	}

	if !mutate(doc) {
		return nil
	}

	encoded, err := json.MarshalIndent(doc, "", "  ")
	if err != nil {
		return err
	}
	encoded = append(encoded, '\n')
	tmp := settingsPath + ".tmp"
	if err := os.WriteFile(tmp, encoded, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, settingsPath)
}
