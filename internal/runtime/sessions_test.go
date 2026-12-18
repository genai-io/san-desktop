package runtime

import (
	"os"
	"path/filepath"
	"testing"
)

func TestRecentSanSessionsReadsAndSortsCache(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)

	workDir := filepath.Join(home, "workspace", "demo")
	if err := os.MkdirAll(workDir, 0o755); err != nil {
		t.Fatalf("mkdir workDir: %v", err)
	}
	resolvedWorkDir := workDir
	if r, err := filepath.EvalSymlinks(workDir); err == nil {
		resolvedWorkDir = r
	}
	cacheDir := filepath.Join(home, ".san", "projects", deriveSanProjectID(resolvedWorkDir), "cache")
	if err := os.MkdirAll(cacheDir, 0o755); err != nil {
		t.Fatalf("mkdir cacheDir: %v", err)
	}

	write := func(name, body string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(cacheDir, name), []byte(body), 0o644); err != nil {
			t.Fatalf("write %s: %v", name, err)
		}
	}

	write("s1.json", `{"version":4,"overview":{"session":"s1","title":"Older thread","messages":4,"last_active":100}}`)
	write("s2.json", `{"version":4,"overview":{"session":"s2","last_prompt":"Optimize scroll performance","messages":6,"last_active":200}}`)
	write("s3.json", `{"version":4,"overview":{"session":"s3","title":"Empty draft","messages":0,"last_active":300}}`)
	write("s4.json", `{"version":4,"overview":{"session":"s4","parent":"s2","title":"Subagent","messages":3,"last_active":400}}`)

	got := RecentSanSessions(workDir, 5)
	if len(got) != 2 {
		t.Fatalf("expected 2 non-empty top-level sessions, got %d: %+v", len(got), got)
	}
	if got[0].ID != "s2" || got[0].LastPrompt != "Optimize scroll performance" {
		t.Fatalf("expected s2 first, got %+v", got[0])
	}
	if got[1].ID != "s1" || got[1].Title != "Older thread" {
		t.Fatalf("expected s1 second, got %+v", got[1])
	}
}
