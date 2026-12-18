package runtime

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

func RecentSanSessions(cwd string, limit int) []SanSessionSummary {
	if strings.TrimSpace(cwd) == "" {
		return nil
	}
	if limit <= 0 {
		limit = 10
	}
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		return nil
	}
	abs, err := filepath.Abs(cwd)
	if err != nil {
		return nil
	}
	if resolved, err := filepath.EvalSymlinks(abs); err == nil {
		abs = resolved
	}

	cacheDirs := candidateSanCacheDirs(home, abs)
	seen := make(map[string]SanSessionSummary)
	for _, dir := range cacheDirs {
		entries, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		for _, e := range entries {
			if e.IsDir() || !strings.HasSuffix(e.Name(), ".json") {
				continue
			}
			raw, err := os.ReadFile(filepath.Join(dir, e.Name()))
			if err != nil {
				continue
			}
			var doc struct {
				Overview struct {
					SessionID  string `json:"session"`
					Parent     string `json:"parent"`
					Title      string `json:"title"`
					LastPrompt string `json:"last_prompt"`
					Messages   int    `json:"messages"`
					LastActive int64  `json:"last_active"`
				} `json:"overview"`
			}
			if json.Unmarshal(raw, &doc) != nil {
				continue
			}
			ov := doc.Overview
			if ov.SessionID == "" || ov.Parent != "" || ov.Messages <= 0 {
				continue
			}
			if prev, ok := seen[ov.SessionID]; !ok || ov.LastActive > prev.LastActive {
				seen[ov.SessionID] = SanSessionSummary{
					ID:         ov.SessionID,
					Title:      strings.TrimSpace(ov.Title),
					LastPrompt: strings.TrimSpace(ov.LastPrompt),
					Messages:   ov.Messages,
					LastActive: ov.LastActive,
				}
			}
		}
	}

	out := make([]SanSessionSummary, 0, len(seen))
	for _, s := range seen {
		out = append(out, s)
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].LastActive > out[j].LastActive
	})
	if len(out) > limit {
		out = out[:limit]
	}
	return out
}

func candidateSanCacheDirs(home, absPath string) []string {
	projectsRoot := filepath.Join(home, ".san", "projects")
	candidates := []string{
		filepath.Join(projectsRoot, deriveSanProjectID(absPath), "cache"),
	}
	// If inside a git repository, also check the enclosing git root's project store.
	dir := absPath
	for {
		if _, err := os.Stat(filepath.Join(dir, ".git")); err == nil {
			if dir != absPath {
				candidates = append(candidates, filepath.Join(projectsRoot, deriveSanProjectID(dir), "cache"))
			}
			break
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			break
		}
		dir = parent
	}
	return candidates
}

func deriveSanProjectID(absPath string) string {
	const maxBytes = 200
	trimmed := strings.TrimLeft(absPath, `/\`)
	encoded := strings.NewReplacer(
		"/", "-",
		`\`, "-",
		":", "-",
		"*", "-",
		"?", "-",
		`"`, "-",
		"<", "-",
		">", "-",
		"|", "-",
	).Replace(trimmed)
	if encoded == "" {
		encoded = "root"
	}
	id := "--" + encoded + "--"
	if len(id) > maxBytes {
		sum := sha256.Sum256([]byte("directory\x00" + absPath))
		suffix := "-" + hex.EncodeToString(sum[:6]) + "--"
		prefix := id[:maxBytes-len(suffix)]
		prefix = strings.TrimRight(prefix, "-")
		id = prefix + suffix
	}
	return id
}
