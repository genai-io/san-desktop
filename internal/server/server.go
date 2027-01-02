package server

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	goruntime "runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"

	"github.com/genai-io/san-desktop/internal/config"
	"github.com/genai-io/san-desktop/internal/pty"
	"github.com/genai-io/san-desktop/internal/runtime"
)

type DirectoryPickerFunc func(defaultDir string) (string, error)
type ImagePickerFunc func(defaultDir string) (string, error)
type OpenURLFunc func(rawURL string) error

type BootstrapInfo struct {
	APIBase  string `json:"apiBase"`
	WSBase   string `json:"wsBase"`
	Token    string `json:"token"`
	Platform string `json:"platform"`
	Arch     string `json:"arch"`
}

type AppUpdateInfo struct {
	CurrentVersion  string `json:"currentVersion"`
	LatestVersion   string `json:"latestVersion"`
	UpdateAvailable bool   `json:"updateAvailable"`
	ReleaseURL      string `json:"releaseURL"`
}

type inspectorProcess struct {
	cmd  *exec.Cmd
	url  string
	done chan struct{}
}

type Server struct {
	token         string
	addr          string
	httpServer    *http.Server
	store         *config.Store
	resolver      *runtime.Resolver
	ptyManager    *pty.Manager
	pickDir       DirectoryPickerFunc
	pickImage     ImagePickerFunc
	openURL       OpenURLFunc
	onThemeChange func(dark bool)
	onAttention   func()
	appVersion    string
	updateMu      sync.Mutex
	updateCache   AppUpdateInfo
	updateAt      time.Time
	inspectorMu   sync.Mutex
	inspectors    map[string]*inspectorProcess
	upgrader      websocket.Upgrader
}

func (s *Server) SetHooks(onThemeChange func(dark bool), onAttention func()) {
	s.onThemeChange = onThemeChange
	s.onAttention = onAttention
}

func (s *Server) SetAppVersion(version string) {
	s.appVersion = strings.TrimSpace(version)
}

func New(store *config.Store, resolver *runtime.Resolver, ptyManager *pty.Manager, pickDir DirectoryPickerFunc, pickImage ImagePickerFunc, openURL OpenURLFunc) *Server {
	var b [32]byte
	_, _ = rand.Read(b[:])
	s := &Server{
		token:      hex.EncodeToString(b[:]),
		store:      store,
		resolver:   resolver,
		ptyManager: ptyManager,
		pickDir:    pickDir,
		pickImage:  pickImage,
		openURL:    openURL,
		inspectors: make(map[string]*inspectorProcess),
		upgrader: websocket.Upgrader{
			ReadBufferSize:  16 * 1024,
			WriteBufferSize: 16 * 1024,
			CheckOrigin: func(r *http.Request) bool {
				return true
			},
		},
	}
	return s
}

func (s *Server) Start() (BootstrapInfo, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return BootstrapInfo{}, err
	}
	s.addr = ln.Addr().String()

	mux := http.NewServeMux()
	mux.HandleFunc("/api/health", s.withAuth(s.handleHealth))
	mux.HandleFunc("/api/app/update", s.withAuth(s.handleAppUpdate))
	mux.HandleFunc("/api/config", s.withAuth(s.handleConfig))
	mux.HandleFunc("/api/theme-scheme", s.withAuth(s.handleThemeScheme))
	mux.HandleFunc("/api/workspaces", s.withAuth(s.handleWorkspaces))
	mux.HandleFunc("/api/personas", s.withAuth(s.handlePersonas))
	mux.HandleFunc("/api/san/update", s.withAuth(s.handleSanUpdate))
	mux.HandleFunc("/api/san/sessions", s.withAuth(s.handleSanSessions))
	mux.HandleFunc("/api/san/inspector", s.withAuth(s.handleSanInspector))
	mux.HandleFunc("/api/dialog/directory", s.withAuth(s.handlePickDirectory))
	mux.HandleFunc("/api/dialog/image", s.withAuth(s.handlePickImage))
	mux.HandleFunc("/api/open-url", s.withAuth(s.handleOpenURL))
	mux.HandleFunc("/api/open-path", s.withAuth(s.handleOpenPath))
	mux.HandleFunc("/api/sessions/snapshot", s.withAuth(s.handleSessionSnapshot))
	mux.HandleFunc("/api/sessions", s.withAuth(s.handleSessions))
	mux.HandleFunc("/api/sessions/", s.withAuth(s.handleSessionByID))
	mux.HandleFunc("/ws/sessions/", s.handleSessionWS)

	s.httpServer = &http.Server{
		Handler:           s.withCORS(mux),
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		_ = s.httpServer.Serve(ln)
	}()

	return s.Bootstrap(), nil
}

func (s *Server) Bootstrap() BootstrapInfo {
	return BootstrapInfo{
		APIBase:  "http://" + s.addr,
		WSBase:   "ws://" + s.addr,
		Token:    s.token,
		Platform: goruntime.GOOS,
		Arch:     goruntime.GOARCH,
	}
}

func (s *Server) Shutdown(ctx context.Context) error {
	s.stopAllInspectors()
	s.ptyManager.CloseAll()
	if s.httpServer != nil {
		return s.httpServer.Shutdown(ctx)
	}
	return nil
}

func (s *Server) stopAllInspectors() {
	s.inspectorMu.Lock()
	procs := make([]*inspectorProcess, 0, len(s.inspectors))
	for k, p := range s.inspectors {
		procs = append(procs, p)
		delete(s.inspectors, k)
	}
	s.inspectorMu.Unlock()
	for _, p := range procs {
		if p.cmd != nil && p.cmd.Process != nil {
			_ = p.cmd.Process.Kill()
		}
	}
}

func (s *Server) withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) checkToken(r *http.Request) bool {
	if auth := r.Header.Get("Authorization"); strings.HasPrefix(auth, "Bearer ") {
		return strings.TrimPrefix(auth, "Bearer ") == s.token
	}
	return r.URL.Query().Get("token") == s.token
}

func (s *Server) withAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.checkToken(r) {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
			return
		}
		next(w, r)
	}
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	cfg := s.store.Get()
	st := s.resolver.Status(r.Context(), cfg.SanBinaryPath)
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":  true,
		"san": st,
	})
}

func (s *Server) handleConfig(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		writeJSON(w, http.StatusOK, s.store.Get())
	case http.MethodPut:
		var next config.Settings
		if err := json.NewDecoder(r.Body).Decode(&next); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		updated, err := s.store.Update(next)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		if updated.Theme != "auto" {
			dark := config.IsDarkTheme(updated.Theme)
			s.ptyManager.SetDarkScheme(dark)
			if s.onThemeChange != nil {
				s.onThemeChange(dark)
			}
		}
		writeJSON(w, http.StatusOK, updated)
	default:
		w.WriteHeader(http.StatusMethodNotAllowed)
	}
}

func (s *Server) handleThemeScheme(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	var body struct {
		Dark bool `json:"dark"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	s.ptyManager.SetDarkScheme(body.Dark)
	if s.onThemeChange != nil {
		s.onThemeChange(body.Dark)
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleSessionSnapshot(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPut {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	var body struct {
		Sessions    []config.SavedSession `json:"sessions"`
		ActiveIndex int                   `json:"activeIndex"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	if err := s.store.SaveSessionSnapshot(body.Sessions, body.ActiveIndex); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleWorkspaces(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodPost:
		var body struct {
			Path string `json:"path"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.Path) == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "path is required"})
			return
		}
		updated, err := s.store.AddWorkspace(body.Path)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, updated)
	case http.MethodDelete:
		var body struct {
			Path string `json:"path"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.Path) == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "path is required"})
			return
		}
		updated, err := s.store.RemoveWorkspace(body.Path)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, updated)
	default:
		w.WriteHeader(http.StatusMethodNotAllowed)
	}
}

func (s *Server) handlePersonas(w http.ResponseWriter, r *http.Request) {
	cwd := r.URL.Query().Get("cwd")
	writeJSON(w, http.StatusOK, map[string]any{
		"personas": runtime.ListPersonas(cwd),
	})
}

func (s *Server) handleSanUpdate(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	cfg := s.store.Get()
	res, err := s.resolver.UpdateOrInstall(r.Context(), cfg.SanBinaryPath)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	st := s.resolver.Status(r.Context(), cfg.SanBinaryPath)
	writeJSON(w, http.StatusOK, map[string]any{
		"result": res,
		"san":    st,
	})
}

func (s *Server) handleSanSessions(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	cwd := strings.TrimSpace(r.URL.Query().Get("cwd"))
	writeJSON(w, http.StatusOK, map[string]any{
		"sessions": runtime.RecentSanSessions(cwd, 10),
	})
}

func (s *Server) handleSanInspector(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	var body struct {
		WorkDir string `json:"workDir"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	workDir := strings.TrimSpace(body.WorkDir)
	if workDir == "" {
		workDir, _ = os.UserHomeDir()
	}
	workDir = filepath.Clean(workDir)
	if info, err := os.Stat(workDir); err != nil || !info.IsDir() {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "workspace directory not found"})
		return
	}

	rawURL, err := s.ensureInspector(r.Context(), workDir)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	if s.openURL != nil {
		_ = s.openURL(rawURL)
	} else {
		_ = openInSystemBrowser(rawURL)
	}
	writeJSON(w, http.StatusOK, map[string]any{"url": rawURL})
}

func (s *Server) ensureInspector(ctx context.Context, workDir string) (string, error) {
	s.inspectorMu.Lock()
	if proc, ok := s.inspectors[workDir]; ok {
		select {
		case <-proc.done:
			delete(s.inspectors, workDir)
		default:
			u := proc.url
			s.inspectorMu.Unlock()
			return u, nil
		}
	}
	s.inspectorMu.Unlock()

	cfg := s.store.Get()
	bin, _ := s.resolver.Resolve(cfg.SanBinaryPath)
	if bin == "" {
		return "", errors.New("san binary not found")
	}

	cmd := exec.Command(bin, "inspector", "--no-open")
	cmd.Dir = workDir
	cmd.Env = runtime.EnrichedEnv()
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return "", err
	}
	if err := cmd.Start(); err != nil {
		return "", err
	}

	done := make(chan struct{})
	urlCh := make(chan string, 1)
	go func() {
		scanner := bufio.NewScanner(stdout)
		for scanner.Scan() {
			line := scanner.Text()
			if idx := strings.Index(line, "http://127.0.0.1:"); idx >= 0 {
				fields := strings.Fields(line[idx:])
				if len(fields) > 0 {
					select {
					case urlCh <- strings.TrimSpace(fields[0]):
					default:
					}
					break
				}
			}
		}
		for scanner.Scan() {
			// Drain remaining stdout so the child never blocks on pipe writes.
		}
	}()
	go func() {
		_ = cmd.Wait()
		close(done)
	}()

	timer := time.NewTimer(5 * time.Second)
	defer timer.Stop()
	select {
	case u := <-urlCh:
		s.inspectorMu.Lock()
		if old, ok := s.inspectors[workDir]; ok && old.cmd != nil && old.cmd.Process != nil {
			_ = old.cmd.Process.Kill()
		}
		s.inspectors[workDir] = &inspectorProcess{cmd: cmd, url: u, done: done}
		s.inspectorMu.Unlock()
		return u, nil
	case <-done:
		return "", errors.New("san inspector exited before listening (upgrade san to v1.27+)")
	case <-ctx.Done():
		_ = cmd.Process.Kill()
		return "", ctx.Err()
	case <-timer.C:
		_ = cmd.Process.Kill()
		return "", errors.New("timed out waiting for san inspector to start")
	}
}

func (s *Server) handlePickDirectory(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	var body struct {
		DefaultDir string `json:"defaultDir"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)

	if s.pickDir == nil {
		writeJSON(w, http.StatusNotImplemented, map[string]string{"error": "native directory picker is unavailable in web mode"})
		return
	}
	selected, err := s.pickDir(body.DefaultDir)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	if selected == "" {
		writeJSON(w, http.StatusOK, map[string]any{"cancelled": true, "path": ""})
		return
	}
	updated, _ := s.store.AddWorkspace(selected)
	writeJSON(w, http.StatusOK, map[string]any{
		"cancelled": false,
		"path":      selected,
		"settings":  updated,
	})
}

func (s *Server) handlePickImage(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	var body struct {
		DefaultDir string `json:"defaultDir"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)

	if s.pickImage == nil {
		writeJSON(w, http.StatusNotImplemented, map[string]string{"error": "native image picker is unavailable in web mode"})
		return
	}
	selected, err := s.pickImage(body.DefaultDir)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"cancelled": selected == "",
		"path":      selected,
	})
}

func (s *Server) handleOpenURL(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	var body struct {
		URL string `json:"url"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid body"})
		return
	}
	parsed, err := url.Parse(body.URL)
	if err != nil || (parsed.Scheme != "https" && parsed.Scheme != "http" && parsed.Scheme != "mailto") {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "unsupported URL scheme"})
		return
	}
	if s.openURL != nil {
		err = s.openURL(body.URL)
	} else {
		err = openInSystemBrowser(body.URL)
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleOpenPath(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	var body struct {
		Path string `json:"path"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.Path) == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "path is required"})
		return
	}
	clean := filepath.Clean(body.Path)
	if _, err := os.Stat(clean); err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "path not found"})
		return
	}
	if err := openPathInFileManager(clean); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleAppUpdate(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	cur := s.appVersion
	if cur == "" {
		cur = "dev"
	}

	s.updateMu.Lock()
	if !s.updateAt.IsZero() && time.Since(s.updateAt) < 30*time.Minute {
		cached := s.updateCache
		s.updateMu.Unlock()
		writeJSON(w, http.StatusOK, cached)
		return
	}
	s.updateMu.Unlock()

	info := AppUpdateInfo{
		CurrentVersion: cur,
		ReleaseURL:     "https://github.com/genai-io/san-desktop/releases/latest",
	}

	ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://api.github.com/repos/genai-io/san-desktop/releases/latest", nil)
	if err == nil {
		req.Header.Set("Accept", "application/vnd.github+json")
		req.Header.Set("User-Agent", "san-desktop")
		resp, err := (&http.Client{Timeout: 4 * time.Second}).Do(req)
		if err == nil {
			defer resp.Body.Close()
			if resp.StatusCode == http.StatusOK {
				var rel struct {
					TagName string `json:"tag_name"`
					HTMLURL string `json:"html_url"`
				}
				if json.NewDecoder(resp.Body).Decode(&rel) == nil && rel.TagName != "" {
					info.LatestVersion = rel.TagName
					if rel.HTMLURL != "" {
						info.ReleaseURL = rel.HTMLURL
					}
					info.UpdateAvailable = isNewerVersion(rel.TagName, cur)
				}
			}
		}
	}

	s.updateMu.Lock()
	s.updateCache = info
	s.updateAt = time.Now()
	s.updateMu.Unlock()

	writeJSON(w, http.StatusOK, info)
}

func (s *Server) handleSessions(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		writeJSON(w, http.StatusOK, map[string]any{"sessions": s.ptyManager.List()})
	case http.MethodPost:
		var opts pty.CreateOptions
		if err := json.NewDecoder(r.Body).Decode(&opts); err != nil && !errors.Is(err, http.ErrBodyReadAfterClose) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		cfg := s.store.Get()
		opts.CustomPath = cfg.SanBinaryPath
		opts.DefaultYolo = cfg.DefaultYolo
		info, err := s.ptyManager.Create(opts)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if info.WorkDir != "" {
			_, _ = s.store.AddWorkspace(info.WorkDir)
		}
		writeJSON(w, http.StatusCreated, info)
	default:
		w.WriteHeader(http.StatusMethodNotAllowed)
	}
}

func (s *Server) handleSessionByID(w http.ResponseWriter, r *http.Request) {
	trimmed := strings.TrimPrefix(r.URL.Path, "/api/sessions/")
	parts := strings.Split(strings.Trim(trimmed, "/"), "/")
	if len(parts) == 0 || parts[0] == "" {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	id := parts[0]

	if len(parts) == 1 && r.Method == http.MethodDelete {
		_ = s.ptyManager.Close(id)
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
		return
	}

	if len(parts) == 1 && r.Method == http.MethodPatch {
		var body struct {
			Title string `json:"title"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		title := strings.TrimSpace(body.Title)
		if title == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "title cannot be empty"})
			return
		}
		info, err := s.ptyManager.Rename(id, title)
		if err != nil {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, info)
		return
	}

	if len(parts) == 2 && parts[1] == "restart" && r.Method == http.MethodPost {
		cfg := s.store.Get()
		info, err := s.ptyManager.Restart(id, cfg.SanBinaryPath, cfg.DefaultYolo)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, info)
		return
	}

	if len(parts) == 2 && parts[1] == "resize" && r.Method == http.MethodPost {
		var body struct {
			Cols int `json:"cols"`
			Rows int `json:"rows"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if err := s.ptyManager.Resize(id, body.Cols, body.Rows); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
		return
	}

	w.WriteHeader(http.StatusNotFound)
}

func (s *Server) handleSessionWS(w http.ResponseWriter, r *http.Request) {
	if !s.checkToken(r) {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	id := strings.Trim(strings.TrimPrefix(r.URL.Path, "/ws/sessions/"), "/")
	if id == "" {
		http.Error(w, "missing session id", http.StatusBadRequest)
		return
	}

	hist, imgs, info, events, unsub, err := s.ptyManager.Subscribe(id)
	if err != nil {
		http.Error(w, err.Error(), http.StatusNotFound)
		return
	}
	defer unsub()

	conn, err := s.upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	defer conn.Close()

	var writeMu sync.Mutex
	sendBinary := func(data []byte) error {
		writeMu.Lock()
		defer writeMu.Unlock()
		return conn.WriteMessage(websocket.BinaryMessage, data)
	}
	sendJSON := func(v any) error {
		writeMu.Lock()
		defer writeMu.Unlock()
		return conn.WriteJSON(v)
	}

	for _, img := range imgs {
		if err := sendJSON(map[string]any{
			"type": "kitty_image",
			"id":   img.ID,
			"cols": img.Cols,
			"rows": img.Rows,
			"data": img.DataBase64,
		}); err != nil {
			return
		}
	}
	if len(hist) > 0 {
		if err := sendBinary(hist); err != nil {
			return
		}
	}
	if info.Status == "exited" {
		_ = sendJSON(map[string]any{"type": "exit", "code": info.ExitCode})
	}

	done := make(chan struct{})
	go func() {
		defer close(done)
		for {
			msgType, payload, err := conn.ReadMessage()
			if err != nil {
				return
			}
			switch msgType {
			case websocket.BinaryMessage:
				_ = s.ptyManager.Write(id, payload)
			case websocket.TextMessage:
				var ctrl struct {
					Type string `json:"type"`
					Cols int    `json:"cols"`
					Rows int    `json:"rows"`
					Data string `json:"data"`
				}
				if err := json.Unmarshal(payload, &ctrl); err == nil {
					switch ctrl.Type {
					case "resize":
						_ = s.ptyManager.Resize(id, ctrl.Cols, ctrl.Rows)
					case "input":
						_ = s.ptyManager.Write(id, []byte(ctrl.Data))
					}
				}
			}
		}
	}()

	for {
		select {
		case <-done:
			return
		case ev := <-events:
			if ev.Exited {
				_ = sendJSON(map[string]any{"type": "exit", "code": ev.ExitCode})
				continue
			}
			if ev.Bell || ev.Notify != "" {
				_ = sendJSON(map[string]any{"type": "attention", "message": ev.Notify})
				if s.onAttention != nil {
					s.onAttention()
				}
				continue
			}
			if ev.KittyDeleteAll {
				_ = sendJSON(map[string]any{"type": "kitty_delete", "id": 0})
				continue
			}
			if ev.KittyDeleteID > 0 {
				_ = sendJSON(map[string]any{"type": "kitty_delete", "id": ev.KittyDeleteID})
				continue
			}
			if ev.KittyImage != nil {
				_ = sendJSON(map[string]any{
					"type": "kitty_image",
					"id":   ev.KittyImage.ID,
					"cols": ev.KittyImage.Cols,
					"rows": ev.KittyImage.Rows,
					"data": ev.KittyImage.DataBase64,
				})
				continue
			}
			if len(ev.Data) > 0 {
				if err := sendBinary(ev.Data); err != nil {
					return
				}
			}
		}
	}
}

func openInSystemBrowser(rawURL string) error {
	switch goruntime.GOOS {
	case "darwin":
		return exec.Command("open", rawURL).Start()
	case "windows":
		return exec.Command("rundll32", "url.dll,FileProtocolHandler", rawURL).Start()
	default:
		return exec.Command("xdg-open", rawURL).Start()
	}
}

func openPathInFileManager(path string) error {
	switch goruntime.GOOS {
	case "darwin":
		return exec.Command("open", path).Start()
	case "windows":
		return exec.Command("explorer", path).Start()
	default:
		return exec.Command("xdg-open", path).Start()
	}
}

func isNewerVersion(latest, current string) bool {
	if latest == "" || current == "" || current == "dev" {
		return false
	}
	lParts, lOK := parseSemver(latest)
	cParts, cOK := parseSemver(current)
	if !lOK || !cOK {
		return false
	}
	for i := 0; i < len(lParts); i++ {
		if lParts[i] != cParts[i] {
			return lParts[i] > cParts[i]
		}
	}
	return false
}

func parseSemver(raw string) ([4]int, bool) {
	s := strings.TrimPrefix(strings.TrimSpace(raw), "v")
	if idx := strings.IndexAny(s, "-+"); idx >= 0 {
		s = s[:idx]
	}
	parts := strings.Split(s, ".")
	if len(parts) < 2 {
		return [4]int{}, false
	}
	var out [4]int
	for i := 0; i < len(parts) && i < len(out); i++ {
		n, err := strconv.Atoi(parts[i])
		if err != nil || n < 0 {
			return [4]int{}, false
		}
		out[i] = n
	}
	return out, true
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
