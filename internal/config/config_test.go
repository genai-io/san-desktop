package config

import (
	"os"
	"path/filepath"
	"testing"
)

func TestDefaultThemeIsBrightWhite(t *testing.T) {
	store, err := NewStoreAt(t.TempDir())
	if err != nil {
		t.Fatalf("new store: %v", err)
	}
	got := store.Get()
	if got.Theme != "bright-white" {
		t.Fatalf("expected default theme bright-white, got %q", got.Theme)
	}
	if IsDarkTheme(got.Theme) {
		t.Fatalf("bright-white should not be dark")
	}
}

func TestLegacyDefaultMigratesToBrightWhite(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "settings.json"), []byte(`{"theme":"obsidian","fontSize":15}`), 0o644); err != nil {
		t.Fatalf("write legacy config: %v", err)
	}
	store, err := NewStoreAt(dir)
	if err != nil {
		t.Fatalf("new store: %v", err)
	}
	got := store.Get()
	if got.Theme != "bright-white" {
		t.Fatalf("expected legacy default obsidian to migrate to bright-white, got %q", got.Theme)
	}
	if got.FontSize != 15 {
		t.Fatalf("expected fontSize 15 preserved, got %d", got.FontSize)
	}
}

func TestContinuitySnapshotAndWindowSizePreservedOnUpdate(t *testing.T) {
	dir := t.TempDir()
	store, err := NewStoreAt(dir)
	if err != nil {
		t.Fatalf("new store: %v", err)
	}
	if err := store.SaveWindowSize(1440, 900); err != nil {
		t.Fatalf("save window size: %v", err)
	}
	if err := store.SaveSessionSnapshot([]SavedSession{
		{Title: "API", WorkDir: "/tmp", Mode: "san"},
		{Title: "Web", WorkDir: "/tmp", Mode: "shell"},
	}, 1); err != nil {
		t.Fatalf("save snapshot: %v", err)
	}

	// Regular settings update omitting continuity fields must preserve them.
	cur := store.Get()
	cur.FontSize = 16
	cur.WindowWidth = 0
	cur.WindowHeight = 0
	cur.LastSessions = nil
	if _, err := store.Update(cur); err != nil {
		t.Fatalf("update settings: %v", err)
	}

	reloaded, err := NewStoreAt(dir)
	if err != nil {
		t.Fatalf("reload store: %v", err)
	}
	got := reloaded.Get()
	if got.WindowWidth != 1440 || got.WindowHeight != 900 {
		t.Fatalf("expected 1440x900, got %dx%d", got.WindowWidth, got.WindowHeight)
	}
	if len(got.LastSessions) != 2 || got.LastSessions[0].Title != "API" || got.ActiveSessionIndex != 1 {
		t.Fatalf("expected saved sessions preserved, got %+v active=%d", got.LastSessions, got.ActiveSessionIndex)
	}
}
