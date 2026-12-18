package config

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sync"
	"time"
)

const currentSchemaVersion = 5
const defaultFontFamily = `"SF Mono", "JetBrains Mono", Menlo, "Cascadia Code", Consolas, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans CJK SC", "Apple Symbols", "Segoe UI Symbol", "Noto Sans Symbols 2", "Apple Color Emoji", "Segoe UI Emoji", monospace`

type Workspace struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Path     string `json:"path"`
	LastUsed int64  `json:"lastUsed"`
}

type SavedSession struct {
	Title    string `json:"title"`
	WorkDir  string `json:"workDir"`
	Mode     string `json:"mode"`
	ResumeID string `json:"resumeId,omitempty"`
}

type Settings struct {
	SchemaVersion      int            `json:"schemaVersion,omitempty"`
	Theme              string         `json:"theme"`
	FontFamily         string         `json:"fontFamily"`
	FontSize           int            `json:"fontSize"`
	Padding            int            `json:"padding"`
	CursorStyle        string         `json:"cursorStyle"`
	CursorBlink        bool           `json:"cursorBlink"`
	SidebarOpen        bool           `json:"sidebarOpen"`
	DefaultYolo        bool           `json:"defaultYolo"`
	SanBinaryPath      string         `json:"sanBinaryPath"`
	DefaultPersona     string         `json:"defaultPersona"`
	Workspaces         []Workspace    `json:"workspaces"`
	WindowWidth        int            `json:"windowWidth,omitempty"`
	WindowHeight       int            `json:"windowHeight,omitempty"`
	LastSessions       []SavedSession `json:"lastSessions,omitempty"`
	ActiveSessionIndex int            `json:"activeSessionIndex,omitempty"`
}

func IsDarkTheme(themeID string) bool {
	switch themeID {
	case "", "auto", "bright-white", "paper-light":
		return false
	default:
		return true
	}
}

type Store struct {
	mu       sync.RWMutex
	path     string
	settings Settings
}

func DefaultSettings() Settings {
	home, _ := os.UserHomeDir()
	ws := []Workspace{}
	if home != "" {
		ws = append(ws, Workspace{
			ID:       "home",
			Name:     filepath.Base(home),
			Path:     home,
			LastUsed: time.Now().Unix(),
		})
	}
	return Settings{
		SchemaVersion: currentSchemaVersion,
		Theme:         "bright-white",
		FontFamily:    defaultFontFamily,
		FontSize:      14,
		Padding:       16,
		CursorStyle:   "bar",
		CursorBlink:   true,
		SidebarOpen:   true,
		DefaultYolo:   true,
		Workspaces:    ws,
	}
}

func NewStore() (*Store, error) {
	cfgDir, err := os.UserConfigDir()
	if err != nil {
		cfgDir = os.TempDir()
	}
	return NewStoreAt(filepath.Join(cfgDir, "san-app"))
}

func NewStoreAt(dir string) (*Store, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	s := &Store{
		path:     filepath.Join(dir, "settings.json"),
		settings: DefaultSettings(),
	}
	_ = s.load()
	return s, nil
}

func (s *Store) load() error {
	data, err := os.ReadFile(s.path)
	if err != nil {
		return err
	}
	var loaded Settings
	if err := json.Unmarshal(data, &loaded); err != nil {
		return err
	}
	s.mu.Lock()
	def := DefaultSettings()
	migrated := false
	if loaded.SchemaVersion < currentSchemaVersion {
		if loaded.SchemaVersion < 2 && (loaded.Theme == "" || loaded.Theme == "obsidian") {
			loaded.Theme = def.Theme
		}
		if loaded.SchemaVersion < 5 {
			loaded.FontFamily = def.FontFamily
		}
		if loaded.SchemaVersion < 4 {
			loaded.DefaultYolo = true
		}
		loaded.SchemaVersion = currentSchemaVersion
		migrated = true
	}
	if loaded.Theme == "" {
		loaded.Theme = def.Theme
	}
	if loaded.FontFamily == "" {
		loaded.FontFamily = def.FontFamily
	}
	if loaded.FontSize < 10 || loaded.FontSize > 32 {
		loaded.FontSize = def.FontSize
	}
	if loaded.Padding < 0 || loaded.Padding > 48 {
		loaded.Padding = def.Padding
	}
	if loaded.CursorStyle == "" {
		loaded.CursorStyle = def.CursorStyle
	}
	if loaded.Workspaces == nil {
		loaded.Workspaces = def.Workspaces
	}
	s.settings = loaded
	var migratedBytes []byte
	if migrated {
		migratedBytes, _ = json.MarshalIndent(s.settings, "", "  ")
	}
	s.mu.Unlock()
	if migrated && len(migratedBytes) > 0 {
		_ = os.WriteFile(s.path, migratedBytes, 0o644)
	}
	return nil
}

func (s *Store) Get() Settings {
	s.mu.RLock()
	defer s.mu.RUnlock()
	cp := s.settings
	cp.Workspaces = append([]Workspace(nil), s.settings.Workspaces...)
	if s.settings.LastSessions != nil {
		cp.LastSessions = append([]SavedSession(nil), s.settings.LastSessions...)
	}
	return cp
}

func (s *Store) Update(next Settings) (Settings, error) {
	s.mu.Lock()
	next.SchemaVersion = currentSchemaVersion
	if next.FontSize < 10 {
		next.FontSize = 10
	}
	if next.FontSize > 32 {
		next.FontSize = 32
	}
	if next.Padding < 0 {
		next.Padding = 0
	}
	if next.Padding > 48 {
		next.Padding = 48
	}
	if next.Theme == "" {
		next.Theme = "bright-white"
	}
	if next.CursorStyle == "" {
		next.CursorStyle = "bar"
	}
	if next.Workspaces == nil {
		next.Workspaces = []Workspace{}
	}
	if next.WindowWidth == 0 {
		next.WindowWidth = s.settings.WindowWidth
	}
	if next.WindowHeight == 0 {
		next.WindowHeight = s.settings.WindowHeight
	}
	if next.LastSessions == nil && s.settings.LastSessions != nil {
		next.LastSessions = append([]SavedSession(nil), s.settings.LastSessions...)
		next.ActiveSessionIndex = s.settings.ActiveSessionIndex
	}
	s.settings = next
	data, err := json.MarshalIndent(s.settings, "", "  ")
	s.mu.Unlock()
	if err != nil {
		return Settings{}, err
	}
	if err := os.WriteFile(s.path, data, 0o644); err != nil {
		return Settings{}, err
	}
	return s.Get(), nil
}

func (s *Store) SaveWindowSize(width, height int) error {
	if width < 760 || height < 520 {
		return nil
	}
	if width > 3840 {
		width = 3840
	}
	if height > 2400 {
		height = 2400
	}
	s.mu.Lock()
	if s.settings.WindowWidth == width && s.settings.WindowHeight == height {
		s.mu.Unlock()
		return nil
	}
	s.settings.WindowWidth = width
	s.settings.WindowHeight = height
	data, err := json.MarshalIndent(s.settings, "", "  ")
	s.mu.Unlock()
	if err != nil {
		return err
	}
	return os.WriteFile(s.path, data, 0o644)
}

func (s *Store) SaveSessionSnapshot(sessions []SavedSession, activeIndex int) error {
	if len(sessions) > 12 {
		sessions = sessions[:12]
	}
	if activeIndex < 0 || activeIndex >= len(sessions) {
		activeIndex = 0
	}
	s.mu.Lock()
	s.settings.LastSessions = append([]SavedSession(nil), sessions...)
	s.settings.ActiveSessionIndex = activeIndex
	data, err := json.MarshalIndent(s.settings, "", "  ")
	s.mu.Unlock()
	if err != nil {
		return err
	}
	return os.WriteFile(s.path, data, 0o644)
}

func (s *Store) AddWorkspace(dirPath string) (Settings, error) {
	clean := filepath.Clean(dirPath)
	cur := s.Get()
	now := time.Now().Unix()
	for i := range cur.Workspaces {
		if cur.Workspaces[i].Path == clean {
			cur.Workspaces[i].LastUsed = now
			return s.Update(cur)
		}
	}
	name := filepath.Base(clean)
	if name == "" || name == "." || name == string(filepath.Separator) {
		name = clean
	}
	cur.Workspaces = append([]Workspace{{
		ID:       clean,
		Name:     name,
		Path:     clean,
		LastUsed: now,
	}}, cur.Workspaces...)
	if len(cur.Workspaces) > 20 {
		cur.Workspaces = cur.Workspaces[:20]
	}
	return s.Update(cur)
}

func (s *Store) RemoveWorkspace(dirPath string) (Settings, error) {
	clean := filepath.Clean(dirPath)
	cur := s.Get()
	filtered := make([]Workspace, 0, len(cur.Workspaces))
	for _, w := range cur.Workspaces {
		if w.Path != clean {
			filtered = append(filtered, w)
		}
	}
	cur.Workspaces = filtered
	return s.Update(cur)
}
