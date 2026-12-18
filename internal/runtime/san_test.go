package runtime

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestEnrichedEnvIncludesTerminalCaps(t *testing.T) {
	env := EnrichedEnv()
	found := map[string]bool{}
	for _, kv := range env {
		switch kv {
		case "TERM=xterm-256color":
			found["TERM"] = true
		case "COLORTERM=truecolor":
			found["COLORTERM"] = true
		case "TERM_PROGRAM=SanApp":
			found["TERM_PROGRAM"] = true
		}
	}
	for _, key := range []string{"TERM", "COLORTERM", "TERM_PROGRAM"} {
		if !found[key] {
			t.Errorf("expected %s in enriched env", key)
		}
	}
}

func TestResolverStatusDoesNotPanic(t *testing.T) {
	r := NewResolver()
	st := r.Status(context.Background(), "")
	if st.OS == "" || st.Arch == "" {
		t.Fatalf("expected OS and Arch populated, got %+v", st)
	}
}

func TestEnsureDefaultYOLOPreservesExistingSettings(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)

	sanDir := filepath.Join(home, ".san")
	if err := os.MkdirAll(sanDir, 0o755); err != nil {
		t.Fatalf("mkdir .san: %v", err)
	}
	settingsPath := filepath.Join(sanDir, "settings.json")
	if err := os.WriteFile(settingsPath, []byte(`{"model":"claude-test","lastOperationMode":"normal"}`), 0o644); err != nil {
		t.Fatalf("seed settings: %v", err)
	}

	if err := EnsureDefaultYOLO(); err != nil {
		t.Fatalf("EnsureDefaultYOLO: %v", err)
	}

	raw, err := os.ReadFile(settingsPath)
	if err != nil {
		t.Fatalf("read settings: %v", err)
	}
	var doc map[string]any
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if doc["model"] != "claude-test" {
		t.Fatalf("expected existing model preserved, got %v", doc["model"])
	}
	if doc["lastOperationMode"] != "bypass" || doc["allowBypass"] != true {
		t.Fatalf("expected YOLO settings applied, got %+v", doc)
	}
}
