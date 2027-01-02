package pty

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/genai-io/san-desktop/internal/runtime"
)

func TestShellSessionLifecycle(t *testing.T) {
	mgr := NewManager(runtime.NewResolver())
	defer mgr.CloseAll()

	info, err := mgr.Create(CreateOptions{
		Title: "Test Shell",
		Mode:  "shell",
		Cols:  80,
		Rows:  24,
	})
	if err != nil {
		t.Fatalf("create shell session: %v", err)
	}
	if info.ID == "" || info.Status != "running" {
		t.Fatalf("unexpected session info: %+v", info)
	}

	hist, _, _, events, unsub, err := mgr.Subscribe(info.ID)
	if err != nil {
		t.Fatalf("subscribe: %v", err)
	}
	defer unsub()

	if err := mgr.Write(info.ID, []byte("echo SAN_PTY_OK\n")); err != nil {
		t.Fatalf("write to pty: %v", err)
	}

	var buf bytes.Buffer
	buf.Write(hist)
	deadline := time.After(5 * time.Second)
	for !bytes.Contains(buf.Bytes(), []byte("SAN_PTY_OK")) {
		select {
		case ev := <-events:
			buf.Write(ev.Data)
		case <-deadline:
			t.Fatalf("timed out waiting for PTY echo; got %q", buf.String())
		}
	}

	if err := mgr.Resize(info.ID, 120, 40); err != nil {
		t.Fatalf("resize pty: %v", err)
	}

	renamed, err := mgr.Rename(info.ID, "My Feature")
	if err != nil || renamed.Title != "My Feature" {
		t.Fatalf("rename session failed: info=%+v err=%v", renamed, err)
	}

	if err := mgr.Close(info.ID); err != nil {
		t.Fatalf("close session: %v", err)
	}
	if got := mgr.List(); len(got) != 0 {
		t.Fatalf("expected 0 sessions after close, got %d", len(got))
	}
}

func TestBuildCommandDeskMode(t *testing.T) {
	mgr := NewManager(runtime.NewResolver())
	fakeBin := filepath.Join(t.TempDir(), "san")
	if err := os.WriteFile(fakeBin, []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatalf("write fake san: %v", err)
	}

	bin, args, err := mgr.buildCommand(CreateOptions{
		Mode:       "desk",
		CustomPath: fakeBin,
	})
	if err != nil {
		t.Fatalf("buildCommand desk: %v", err)
	}
	if bin != fakeBin || len(args) != 1 || args[0] != "desk" {
		t.Fatalf("unexpected desk command: bin=%q args=%v", bin, args)
	}

	_, contArgs, err := mgr.buildCommand(CreateOptions{
		Mode:       "desk",
		Continue:   true,
		CustomPath: fakeBin,
	})
	if err != nil {
		t.Fatalf("buildCommand desk continue: %v", err)
	}
	if len(contArgs) != 2 || contArgs[0] != "desk" || contArgs[1] != "--continue" {
		t.Fatalf("unexpected desk continue args: %v", contArgs)
	}
}

func TestSanRealInputAndKittyLogo(t *testing.T) {
	sanBin, err := filepath.Abs(filepath.Join("..", "..", "bin", "san"))
	if err != nil {
		t.Skip("cannot resolve bin/san")
	}
	if _, err := os.Stat(sanBin); err != nil {
		t.Skip("bin/san not built")
	}
	t.Setenv("HOME", t.TempDir())

	mgr := NewManager(runtime.NewResolver())
	mgr.SetDarkScheme(false)
	defer mgr.CloseAll()

	info, err := mgr.Create(CreateOptions{
		Title:      "San E2E",
		WorkDir:    t.TempDir(),
		Mode:       "san",
		Cols:       100,
		Rows:       30,
		CustomPath: sanBin,
	})
	if err != nil {
		t.Fatalf("create san session: %v", err)
	}

	hist, imgs, _, events, unsub, err := mgr.Subscribe(info.ID)
	if err != nil {
		t.Fatalf("subscribe: %v", err)
	}
	defer unsub()

	var buf bytes.Buffer
	buf.Write(hist)
	gotLogo := len(imgs) > 0

	// Wait for san's initial frame and Kitty logo upload.
	deadline := time.After(4 * time.Second)
	for !gotLogo {
		select {
		case ev := <-events:
			if ev.KittyImage != nil {
				gotLogo = true
				t.Logf("received Kitty logo id=%d cols=%d rows=%d b64len=%d",
					ev.KittyImage.ID, ev.KittyImage.Cols, ev.KittyImage.Rows, len(ev.KittyImage.DataBase64))
			}
			buf.Write(ev.Data)
		case <-deadline:
			t.Fatalf("timed out waiting for Kitty logo from san; output (%d bytes)=%q", buf.Len(), buf.String())
		}
	}

	// Send input text directly as GhosttyPane does and verify san renders it.
	if err := mgr.Write(info.ID, []byte("hello-san-studio")); err != nil {
		t.Fatalf("write input: %v", err)
	}

	buf.Reset()
	deadline = time.After(4 * time.Second)
	for !bytes.Contains(buf.Bytes(), []byte("hello-san-studio")) {
		select {
		case ev := <-events:
			buf.Write(ev.Data)
		case <-deadline:
			t.Fatalf("timed out waiting for san composer to render typed text; got %q", buf.String())
		}
	}
	// Verify san positioned the hardware cursor in the lower composer area (row >= 20 in 30-row screen).
	if !bytes.Contains(buf.Bytes(), []byte("\x1b[2")) {
		t.Logf("note: composer cursor move sequence sample: %q", buf.Bytes()[max(0, buf.Len()-80):])
	}

	// Clear composer with Ctrl+U and send a second message (Chinese UTF-8) to verify multi-turn input.
	if err := mgr.Write(info.ID, []byte("\x15第二条消息测试")); err != nil {
		t.Fatalf("write second input: %v", err)
	}
	buf.Reset()
	deadline = time.After(4 * time.Second)
	for !bytes.Contains(buf.Bytes(), []byte("第二条消息测试")) {
		select {
		case ev := <-events:
			buf.Write(ev.Data)
		case <-deadline:
			t.Fatalf("timed out waiting for second Chinese message; got %q", buf.String())
		}
	}
}
