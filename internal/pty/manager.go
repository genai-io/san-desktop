package pty

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"

	gopty "github.com/aymanbagabas/go-pty"

	"github.com/genai-io/san-desktop/internal/runtime"
)

const maxHistoryBytes = 256 * 1024

type CreateOptions struct {
	Title       string `json:"title"`
	WorkDir     string `json:"workDir"`
	Mode        string `json:"mode"` // "san" | "continue" | "resume" | "desk" | "shell"
	ResumeID    string `json:"resumeId,omitempty"`
	Persona     string `json:"persona"`
	Cols        int    `json:"cols"`
	Rows        int    `json:"rows"`
	CustomPath  string `json:"-"`
	DefaultYolo bool   `json:"-"`
	Continue    bool   `json:"-"`
}

type SessionInfo struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	WorkDir   string `json:"workDir"`
	Mode      string `json:"mode"`
	ResumeID  string `json:"resumeId,omitempty"`
	Persona   string `json:"persona"`
	Status    string `json:"status"` // "running" | "exited"
	ExitCode  int    `json:"exitCode"`
	CreatedAt int64  `json:"createdAt"`
	Cols      int    `json:"cols"`
	Rows      int    `json:"rows"`
}

type Event struct {
	Data           []byte
	Exited         bool
	ExitCode       int
	Bell           bool
	Notify         string
	KittyImage     *KittyImage
	KittyDeleteAll bool
	KittyDeleteID  uint32
}

type subscriber struct {
	ch chan Event
}

type session struct {
	mu           sync.Mutex
	mgr          *Manager
	info         SessionInfo
	pt           gopty.Pty
	cmd          *gopty.Cmd
	history      []byte
	images       map[uint32]KittyImage
	kitty        kittyStreamParser
	attention    attentionParser
	subs         map[*subscriber]struct{}
	closed       bool
	binPath      string
	binArgs      []string
	schemeSub    bool
	oscTail      []byte
}

type Manager struct {
	mu         sync.RWMutex
	resolver   *runtime.Resolver
	sessions   map[string]*session
	darkScheme bool
}

func NewManager(resolver *runtime.Resolver) *Manager {
	return &Manager{
		resolver:   resolver,
		sessions:   make(map[string]*session),
		darkScheme: false,
	}
}

func (m *Manager) SetDarkScheme(dark bool) {
	m.mu.Lock()
	m.darkScheme = dark
	list := make([]*session, 0, len(m.sessions))
	for _, s := range m.sessions {
		list = append(list, s)
	}
	m.mu.Unlock()

	_ = runtime.SyncSanTheme(dark)

	seq := mode2031Sequence(dark)
	for _, s := range list {
		s.mu.Lock()
		pt := s.pt
		isSan := s.info.Mode != "shell"
		cols := s.info.Cols
		rows := s.info.Rows
		if isSan && pt != nil {
			// Clear stale pre-theme frames so reconnecting clients only replay
			// san's fresh new-theme redraw (prevents 256KB WASM replay stalls).
			s.history = nil
		}
		s.mu.Unlock()
		if pt != nil && isSan {
			_, _ = pt.Write(seq)
			if cols > 0 && rows > 0 {
				_ = pt.Resize(cols, rows)
			}
		}
	}
}

func (m *Manager) isDarkScheme() bool {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.darkScheme
}

func mode2031Sequence(dark bool) []byte {
	if dark {
		return []byte("\x1b[?997;1n")
	}
	return []byte("\x1b[?997;2n")
}

func osc11Response(dark bool) []byte {
	if dark {
		return []byte("\x1b]11;rgb:0d0d/0f0f/1414\x1b\\")
	}
	return []byte("\x1b]11;rgb:ffff/ffff/ffff\x1b\\")
}

func newID() string {
	var b [8]byte
	_, _ = rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

func (m *Manager) Create(opts CreateOptions) (SessionInfo, error) {
	if opts.Cols <= 0 {
		opts.Cols = 110
	}
	if opts.Rows <= 0 {
		opts.Rows = 34
	}
	if opts.Mode == "" {
		opts.Mode = "san"
	}

	workDir := opts.WorkDir
	if workDir == "" {
		workDir, _ = os.UserHomeDir()
	}
	if workDir != "" {
		if info, err := os.Stat(workDir); err != nil || !info.IsDir() {
			workDir, _ = os.UserHomeDir()
		}
	}

	binPath, args, err := m.buildCommand(opts)
	if err != nil {
		return SessionInfo{}, err
	}
	if opts.Mode != "shell" {
		_ = runtime.SyncSanTheme(m.isDarkScheme())
		if opts.DefaultYolo {
			_ = runtime.EnsureDefaultYOLO()
		}
	}

	title := opts.Title
	if title == "" {
		base := filepath.Base(workDir)
		if base == "" || base == "." {
			base = "Workspace"
		}
		if opts.Mode == "shell" {
			title = base + " · Shell"
		} else if opts.Mode == "desk" {
			title = "Desk"
		} else if opts.Persona != "" {
			title = base + " · " + opts.Persona
		} else {
			title = base
		}
	}

	s := &session{
		mgr: m,
		info: SessionInfo{
			ID:        newID(),
			Title:     title,
			WorkDir:   workDir,
			Mode:      opts.Mode,
			ResumeID:  opts.ResumeID,
			Persona:   opts.Persona,
			Status:    "running",
			CreatedAt: time.Now().Unix(),
			Cols:      opts.Cols,
			Rows:      opts.Rows,
		},
		images:  make(map[uint32]KittyImage),
		subs:    make(map[*subscriber]struct{}),
		binPath: binPath,
		binArgs: args,
	}

	if err := s.start(); err != nil {
		return SessionInfo{}, err
	}

	m.mu.Lock()
	m.sessions[s.info.ID] = s
	m.mu.Unlock()

	return s.snapshotInfo(), nil
}

func (m *Manager) buildCommand(opts CreateOptions) (string, []string, error) {
	if opts.Mode == "shell" {
		sh, shArgs := runtime.DefaultShell()
		return sh, shArgs, nil
	}

	bin, _ := m.resolver.Resolve(opts.CustomPath)
	if bin == "" {
		return "", nil, errors.New("san binary not found; click Install / Update in the app to download san")
	}

	if opts.Mode == "desk" {
		args := []string{"desk"}
		if opts.ResumeID != "" {
			args = append(args, "--resume", opts.ResumeID)
		} else if opts.Continue {
			args = append(args, "--continue")
		}
		if opts.Persona != "" {
			args = append(args, "--persona", opts.Persona)
		}
		return bin, args, nil
	}

	args := []string{"--tui-mode", "fullscreen"}
	switch opts.Mode {
	case "continue":
		args = append(args, "--continue")
	case "resume":
		args = append(args, "--resume")
		if opts.ResumeID != "" {
			args = append(args, opts.ResumeID)
		}
	}
	if opts.Persona != "" {
		args = append(args, "--persona", opts.Persona)
	}
	return bin, args, nil
}

func (s *session) start() error {
	pt, err := gopty.New()
	if err != nil {
		return fmt.Errorf("create pty: %w", err)
	}
	if err := pt.Resize(s.info.Cols, s.info.Rows); err != nil {
		_ = pt.Close()
		return fmt.Errorf("resize pty: %w", err)
	}

	cmd := pt.Command(s.binPath, s.binArgs...)
	cmd.Dir = s.info.WorkDir
	env := runtime.EnrichedEnv()
	if s.mgr != nil && s.mgr.isDarkScheme() {
		env = append(env, "COLORFGBG=15;0")
	} else {
		env = append(env, "COLORFGBG=0;15")
	}
	env = append(env, "SAN_IMAGE_PROTOCOL=kitty-placeholder", "TUI_IMAGE_PROTOCOL=kitty-placeholder")
	cmd.Env = env

	if err := cmd.Start(); err != nil {
		_ = pt.Close()
		return fmt.Errorf("start %s: %w", filepath.Base(s.binPath), err)
	}

	s.mu.Lock()
	s.pt = pt
	s.cmd = cmd
	s.info.Status = "running"
	s.info.ExitCode = 0
	s.closed = false
	s.schemeSub = false
	s.oscTail = nil
	s.images = make(map[uint32]KittyImage)
	s.kitty = kittyStreamParser{}
	s.attention = attentionParser{}
	s.mu.Unlock()

	go s.readLoop(pt)
	go s.waitLoop(cmd, pt)
	return nil
}

func (s *session) respondToTerminalQueries(pt gopty.Pty, chunk []byte) {
	if s.info.Mode == "shell" {
		return
	}
	s.mu.Lock()
	combined := append(s.oscTail, chunk...)
	if len(combined) > 32 {
		s.oscTail = append([]byte(nil), combined[len(combined)-32:]...)
	} else {
		s.oscTail = append([]byte(nil), combined...)
	}
	dark := s.mgr != nil && s.mgr.isDarkScheme()

	var replies [][]byte
	if bytes.Contains(combined, []byte("\x1b]11;?\x07")) || bytes.Contains(combined, []byte("\x1b]11;?\x1b\\")) {
		replies = append(replies, osc11Response(dark))
		s.oscTail = nil
	}
	if bytes.Contains(combined, []byte("\x1b[?2031h")) || bytes.Contains(combined, []byte("\x1b[?996n")) {
		s.schemeSub = true
		replies = append(replies, mode2031Sequence(dark))
		s.oscTail = nil
	}
	if bytes.Contains(combined, []byte("\x1b[?2031l")) {
		s.schemeSub = false
	}
	s.mu.Unlock()

	for _, r := range replies {
		_, _ = pt.Write(r)
	}
}

func (s *session) readLoop(pt gopty.Pty) {
	buf := make([]byte, 64*1024)
	for {
		n, err := pt.Read(buf)
		if n > 0 {
			chunk := make([]byte, n)
			copy(chunk, buf[:n])
			s.respondToTerminalQueries(pt, chunk)
			s.processAndBroadcast(chunk)
		}
		if err != nil {
			if !errors.Is(err, io.EOF) {
				// PTY closed on exit or termination.
			}
			return
		}
	}
}

func (s *session) waitLoop(cmd *gopty.Cmd, pt gopty.Pty) {
	err := cmd.Wait()
	code := 0
	if err != nil && cmd.ProcessState != nil {
		code = cmd.ProcessState.ExitCode()
	}

	s.mu.Lock()
	if s.cmd == cmd {
		s.info.Status = "exited"
		s.info.ExitCode = code
		s.pt = nil
		s.cmd = nil
		for sub := range s.subs {
			select {
			case sub.ch <- Event{Exited: true, ExitCode: code}:
			default:
			}
		}
	}
	s.mu.Unlock()
	_ = pt.Close()
}

func (s *session) processAndBroadcast(chunk []byte) {
	s.mu.Lock()
	defer s.mu.Unlock()

	clean, actions := s.kitty.Feed(chunk)
	for _, act := range actions {
		switch {
		case act.deleteAll:
			s.images = make(map[uint32]KittyImage)
			for sub := range s.subs {
				select {
				case sub.ch <- Event{KittyDeleteAll: true}:
				default:
				}
			}
		case act.deleteID > 0:
			delete(s.images, act.deleteID)
			for sub := range s.subs {
				select {
				case sub.ch <- Event{KittyDeleteID: act.deleteID}:
				default:
				}
			}
		case act.upload != nil:
			img := *act.upload
			s.images[img.ID] = img
			for sub := range s.subs {
				cp := img
				select {
				case sub.ch <- Event{KittyImage: &cp}:
				default:
				}
			}
		}
	}

	if len(clean) == 0 {
		return
	}
	bell, notify := s.attention.Feed(clean)
	s.history = append(s.history, clean...)
	if len(s.history) > maxHistoryBytes*2 {
		s.history = append([]byte(nil), s.history[len(s.history)-maxHistoryBytes:]...)
	}
	for sub := range s.subs {
		cp := make([]byte, len(clean))
		copy(cp, clean)
		select {
		case sub.ch <- Event{Data: cp}:
		default:
		}
		if bell || notify != "" {
			select {
			case sub.ch <- Event{Bell: bell, Notify: notify}:
			default:
			}
		}
	}
}

func (s *session) snapshotInfo() SessionInfo {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.info
}

func (m *Manager) List() []SessionInfo {
	m.mu.RLock()
	out := make([]SessionInfo, 0, len(m.sessions))
	for _, s := range m.sessions {
		out = append(out, s.snapshotInfo())
	}
	m.mu.RUnlock()
	sort.Slice(out, func(i, j int) bool {
		return out[i].CreatedAt < out[j].CreatedAt
	})
	return out
}

func (m *Manager) Subscribe(id string) ([]byte, []KittyImage, SessionInfo, <-chan Event, func(), error) {
	m.mu.RLock()
	s, ok := m.sessions[id]
	m.mu.RUnlock()
	if !ok {
		return nil, nil, SessionInfo{}, nil, nil, fmt.Errorf("session %s not found", id)
	}

	sub := &subscriber{ch: make(chan Event, 256)}
	s.mu.Lock()
	hist := make([]byte, len(s.history))
	copy(hist, s.history)
	imgs := make([]KittyImage, 0, len(s.images))
	for _, img := range s.images {
		imgs = append(imgs, img)
	}
	info := s.info
	s.subs[sub] = struct{}{}
	s.mu.Unlock()

	unsub := func() {
		s.mu.Lock()
		delete(s.subs, sub)
		s.mu.Unlock()
	}
	return hist, imgs, info, sub.ch, unsub, nil
}

func (m *Manager) Write(id string, data []byte) error {
	m.mu.RLock()
	s, ok := m.sessions[id]
	m.mu.RUnlock()
	if !ok {
		return fmt.Errorf("session %s not found", id)
	}
	s.mu.Lock()
	pt := s.pt
	s.mu.Unlock()
	if pt == nil {
		return errors.New("session is not running")
	}
	_, err := pt.Write(data)
	return err
}

func (m *Manager) Resize(id string, cols, rows int) error {
	if cols <= 0 || rows <= 0 {
		return nil
	}
	m.mu.RLock()
	s, ok := m.sessions[id]
	m.mu.RUnlock()
	if !ok {
		return fmt.Errorf("session %s not found", id)
	}
	s.mu.Lock()
	s.info.Cols = cols
	s.info.Rows = rows
	pt := s.pt
	s.mu.Unlock()
	if pt == nil {
		return nil
	}
	return pt.Resize(cols, rows)
}

func (m *Manager) Rename(id string, title string) (SessionInfo, error) {
	m.mu.RLock()
	s, ok := m.sessions[id]
	m.mu.RUnlock()
	if !ok {
		return SessionInfo{}, fmt.Errorf("session %s not found", id)
	}
	s.mu.Lock()
	s.info.Title = title
	info := s.info
	s.mu.Unlock()
	return info, nil
}

func (m *Manager) Restart(id string, customPath string, defaultYolo bool) (SessionInfo, error) {
	m.mu.RLock()
	s, ok := m.sessions[id]
	m.mu.RUnlock()
	if !ok {
		return SessionInfo{}, fmt.Errorf("session %s not found", id)
	}

	s.terminate()

	restartMode := s.info.Mode
	continueDesk := false
	if restartMode == "san" {
		restartMode = "continue"
	} else if restartMode == "desk" {
		continueDesk = true
	}
	binPath, args, err := m.buildCommand(CreateOptions{
		WorkDir:     s.info.WorkDir,
		Mode:        restartMode,
		ResumeID:    s.info.ResumeID,
		Persona:     s.info.Persona,
		Cols:        s.info.Cols,
		Rows:        s.info.Rows,
		CustomPath:  customPath,
		DefaultYolo: defaultYolo,
		Continue:    continueDesk,
	})
	if err != nil {
		return SessionInfo{}, err
	}
	if s.info.Mode != "shell" && defaultYolo {
		_ = runtime.EnsureDefaultYOLO()
	}

	s.mu.Lock()
	s.history = nil
	s.binPath = binPath
	s.binArgs = args
	s.mu.Unlock()

	if err := s.start(); err != nil {
		return SessionInfo{}, err
	}
	return s.snapshotInfo(), nil
}

func (m *Manager) Close(id string) error {
	m.mu.Lock()
	s, ok := m.sessions[id]
	if ok {
		delete(m.sessions, id)
	}
	m.mu.Unlock()
	if !ok {
		return nil
	}
	s.terminate()
	return nil
}

func (m *Manager) CloseAll() {
	m.mu.Lock()
	all := make([]*session, 0, len(m.sessions))
	for _, s := range m.sessions {
		all = append(all, s)
	}
	m.sessions = make(map[string]*session)
	m.mu.Unlock()
	for _, s := range all {
		s.terminate()
	}
}

func (s *session) terminate() {
	s.mu.Lock()
	pt := s.pt
	cmd := s.cmd
	s.closed = true
	s.mu.Unlock()

	if cmd != nil && cmd.Process != nil {
		_ = cmd.Process.Kill()
	}
	if pt != nil {
		_ = pt.Close()
	}
}
