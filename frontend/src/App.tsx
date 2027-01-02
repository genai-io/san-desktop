import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  History,
  ImagePlus,
  LayoutGrid,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  Terminal as TerminalIcon,
  Trash2,
  X,
} from 'lucide-react';
import {
  api,
  type SanSessionSummary,
  type SanStatus,
  type SessionInfo,
  type SessionMode,
  type Settings,
  type Workspace,
} from './lib/api';
import { AUTO_THEME_ID, resolveTheme } from './themes/palettes';
import { GhosttyPane } from './components/GhosttyPane';
import { SanLogo } from './components/SanLogo';
import { SettingsDrawer } from './components/SettingsDrawer';
import { WelcomeScreen } from './components/WelcomeScreen';

const FALLBACK_SETTINGS: Settings = {
  theme: 'bright-white',
  fontFamily:
    '"SF Mono", "JetBrains Mono", Menlo, "Cascadia Code", Consolas, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans CJK SC", "Apple Symbols", "Segoe UI Symbol", "Noto Sans Symbols 2", "Apple Color Emoji", "Segoe UI Emoji", monospace',
  fontSize: 14,
  padding: 16,
  cursorStyle: 'bar',
  cursorBlink: true,
  sidebarOpen: true,
  defaultYolo: true,
  sanBinaryPath: '',
  defaultPersona: '',
  workspaces: [],
};

function quotePath(p: string): string {
  if (!/[\s"'\\$`!()&;|<>?*]/.test(p)) return p;
  return `'${p.replace(/'/g, `'\\''`)}'`;
}

function folderName(dirPath: string): string {
  const parts = dirPath.replace(/[\\/]+$/, '').split(/[\\/]/);
  return parts[parts.length - 1] || dirPath;
}

const SESSION_CODENAMES = [
  'amber',
  'birch',
  'cedar',
  'cove',
  'drift',
  'fern',
  'frost',
  'harbor',
  'linen',
  'meadow',
  'mist',
  'moss',
  'pine',
  'quartz',
  'reed',
  'river',
  'sage',
  'slate',
  'spark',
  'tide',
] as const;

const SESSION_CODENAME_SET = new Set<string>(SESSION_CODENAMES);

function pickSessionCodename(existingTitles: Iterable<string>): string {
  const used = new Set<string>();
  for (const t of existingTitles) used.add(t.trim().toLowerCase());
  const available = SESSION_CODENAMES.filter((w) => !used.has(w));
  const pool = available.length > 0 ? available : SESSION_CODENAMES;
  return pool[Math.floor(Math.random() * pool.length)];
}

function isGenericSessionTitle(title: string | undefined): boolean {
  const t = (title ?? '').trim();
  if (!t) return true;
  if (SESSION_CODENAME_SET.has(t.toLowerCase())) return true;
  return /^(Session \d+|Chat \d+|Main|Continue|Resume|SAN)$/i.test(t);
}

function formatSummaryTitle(summary: SanSessionSummary | undefined): string {
  if (!summary) return '';
  const raw = (summary.title || summary.lastPrompt || '').replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  return raw.length > 34 ? `${raw.slice(0, 33).trimEnd()}…` : raw;
}

export function App() {
  const [ready, setReady] = useState(false);
  const [platform, setPlatform] = useState('darwin');
  const [sanStatus, setSanStatus] = useState<SanStatus | null>(null);
  const [settings, setSettings] = useState<Settings>(FALLBACK_SETTINGS);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [restartCounts, setRestartCounts] = useState<Record<string, number>>({});
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false,
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activityMap, setActivityMap] = useState<Record<string, 'streaming' | 'unread'>>({});
  const [collapsedDirs, setCollapsedDirs] = useState<Record<string, boolean>>({});
  const [openMenu, setOpenMenu] = useState<{ path: string; top: number; left: number } | null>(null);
  const [editingSession, setEditingSession] = useState<{ id: string; location: 'sidebar' | 'header' } | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const bootstrappedRef = useRef(false);
  const settingsRef = useRef<Settings>(FALLBACK_SETTINGS);
  settingsRef.current = settings;
  const activeIdRef = useRef<string | null>(activeId);
  activeIdRef.current = activeId;
  const quietTimersRef = useRef<Record<string, number>>({});
  const sessionReadyAtRef = useRef<Record<string, number>>({});
  const snapshotTimerRef = useRef<number | null>(null);
  const manualRenamedRef = useRef<Set<string>>(new Set());
  const preExistingSanIdsRef = useRef<Map<string, Set<string>>>(new Map());

  const theme = useMemo(() => resolveTheme(settings.theme, systemDark), [settings.theme, systemDark]);
  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeId) ?? null,
    [sessions, activeId],
  );

  // Merge configured workspaces with any active session workDirs so every session has a project parent.
  const projects = useMemo<Workspace[]>(() => {
    const map = new Map<string, Workspace>();
    for (const ws of settings.workspaces) {
      map.set(ws.path, ws);
    }
    for (const s of sessions) {
      if (s.workDir && !map.has(s.workDir)) {
        map.set(s.workDir, {
          id: s.workDir,
          name: folderName(s.workDir),
          path: s.workDir,
          lastUsed: s.createdAt,
        });
      }
    }
    return Array.from(map.values());
  }, [settings.workspaces, sessions]);

  const sessionsByProject = useMemo(() => {
    const grouped = new Map<string, SessionInfo[]>();
    for (const s of sessions) {
      const list = grouped.get(s.workDir) ?? [];
      list.push(s);
      grouped.set(s.workDir, list);
    }
    return grouped;
  }, [sessions]);

  const clearSessionActivity = useCallback((id: string) => {
    const timer = quietTimersRef.current[id];
    if (timer !== undefined) {
      window.clearTimeout(timer);
      delete quietTimersRef.current[id];
    }
    setActivityMap((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const handleSessionActivity = useCallback((id: string) => {
    if (id === activeIdRef.current) return;
    if (performance.now() < (sessionReadyAtRef.current[id] ?? 0)) return;
    setActivityMap((prev) => (prev[id] === 'streaming' ? prev : { ...prev, [id]: 'streaming' }));
    const existing = quietTimersRef.current[id];
    if (existing !== undefined) {
      window.clearTimeout(existing);
    }
    quietTimersRef.current[id] = window.setTimeout(() => {
      delete quietTimersRef.current[id];
      if (id === activeIdRef.current) return;
      setActivityMap((prev) => (prev[id] === 'streaming' ? { ...prev, [id]: 'unread' } : prev));
    }, 2400);
  }, []);

  const handleSessionAttention = useCallback((id: string) => {
    if (id === activeIdRef.current) return;
    const existing = quietTimersRef.current[id];
    if (existing !== undefined) {
      window.clearTimeout(existing);
      delete quietTimersRef.current[id];
    }
    setActivityMap((prev) => (prev[id] === 'unread' ? prev : { ...prev, [id]: 'unread' }));
  }, []);

  const updateSettings = useCallback(async (patch: Partial<Settings>) => {
    const nextSettings: Settings = { ...settingsRef.current, ...patch };
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    try {
      const saved = await api.saveConfig(nextSettings);
      settingsRef.current = saved;
      if (patch.theme === AUTO_THEME_ID) {
        const isDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
        await api.setThemeScheme(isDark);
      }
    } catch {
      // Optimistic state already applied
    }
  }, []);

  const refreshHealth = useCallback(async () => {
    const h = await api.health();
    setSanStatus(h.san);
    return h.san;
  }, []);

  const createSession = useCallback(
    async (opts: { workDir?: string; mode?: SessionMode; resumeId?: string; title?: string }) => {
      setErrorBanner(null);
      setOpenMenu(null);
      try {
        const workDir = opts.workDir ?? activeSession?.workDir ?? projects[0]?.path;
        const mode = opts.mode ?? 'san';
        const existingTitles = sessions.map((s) => s.title);
        let label = opts.title?.trim() || '';
        let resumeId = opts.resumeId;
        let baselineIds: Set<string> | null = null;
        if (workDir && mode !== 'shell' && mode !== 'desk') {
          const recent = await api
            .recentSanSessions(workDir)
            .then((r) => r.sessions)
            .catch(() => []);
          if (mode === 'san') {
            baselineIds = new Set(recent.map((r) => r.id));
          } else if (mode === 'continue') {
            if (!label) label = formatSummaryTitle(recent[0]) || pickSessionCodename(existingTitles);
            if (!resumeId && recent[0]?.id) resumeId = recent[0].id;
          }
        }
        if (!label) {
          if (mode === 'shell') {
            label = 'Shell';
          } else if (mode === 'desk') {
            label = 'Desk';
          } else if (mode === 'resume' && !resumeId) {
            label = 'History';
          } else {
            label = pickSessionCodename(existingTitles);
          }
        }

        const created = await api.createSession({
          title: label,
          workDir,
          mode,
          resumeId,
        });
        if (baselineIds) {
          preExistingSanIdsRef.current.set(created.id, baselineIds);
        }
        sessionReadyAtRef.current[created.id] = performance.now() + 3000;
        setSessions((prev) => [...prev, created]);
        setActiveId(created.id);
        if (workDir) {
          setCollapsedDirs((prev) => ({ ...prev, [workDir]: false }));
        }
        const cfg = await api.getConfig();
        setSettings(cfg);
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'Failed to start session');
      }
    },
    [activeSession?.workDir, projects, sessions],
  );

  const closeSession = useCallback(
    async (id: string) => {
      clearSessionActivity(id);
      delete sessionReadyAtRef.current[id];
      await api.closeSession(id).catch(() => {});
      setSessions((prev) => {
        const next = prev.filter((s) => s.id !== id);
        setActiveId((cur) => {
          if (cur !== id) return cur;
          return next.length > 0 ? next[next.length - 1].id : null;
        });
        return next;
      });
    },
    [clearSessionActivity],
  );

  const restartSession = useCallback(
    async (id: string) => {
      setErrorBanner(null);
      clearSessionActivity(id);
      sessionReadyAtRef.current[id] = performance.now() + 3000;
      try {
        const restarted = await api.restartSession(id);
        setSessions((prev) =>
          prev.map((s) => (s.id === id ? { ...restarted, status: 'running', exitCode: 0 } : s)),
        );
        setRestartCounts((prev) => ({ ...prev, [id]: (prev[id] ?? 0) + 1 }));
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'Failed to restart session');
      }
    },
    [clearSessionActivity],
  );

  const handleSessionExit = useCallback((id: string, code: number) => {
    setSessions((prev) =>
      prev.map((s) => (s.id === id ? { ...s, status: 'exited', exitCode: code } : s)),
    );
  }, []);

  const startRenameSession = useCallback((session: SessionInfo, location: 'sidebar' | 'header') => {
    setEditingSession({ id: session.id, location });
    setEditingTitle(session.title);
  }, []);

  const cancelRenameSession = useCallback(() => {
    setEditingSession(null);
    setEditingTitle('');
    requestAnimationFrame(() => window.dispatchEvent(new Event('san:focus-terminal')));
  }, []);

  const commitRenameSession = useCallback(async () => {
    if (!editingSession) return;
    const targetId = editingSession.id;
    const trimmed = editingTitle.trim();
    setEditingSession(null);
    setEditingTitle('');
    if (trimmed) {
      manualRenamedRef.current.add(targetId);
      setSessions((prev) =>
        prev.map((s) => (s.id === targetId ? { ...s, title: trimmed } : s)),
      );
      try {
        const updated = await api.renameSession(targetId, trimmed);
        setSessions((prev) => prev.map((s) => (s.id === targetId ? updated : s)));
      } catch {
        // Keep optimistic UI state on transient error
      }
    }
    requestAnimationFrame(() => window.dispatchEvent(new Event('san:focus-terminal')));
  }, [editingSession, editingTitle]);

  const handleAddProject = useCallback(async () => {
    try {
      const res = await api.pickDirectory(activeSession?.workDir ?? projects[0]?.path);
      if (res.cancelled || !res.path) return;
      if (res.settings) setSettings(res.settings);
      await createSession({ workDir: res.path, mode: 'san' });
    } catch (err) {
      const manual = window.prompt('Enter project folder path:', activeSession?.workDir ?? '');
      if (manual && manual.trim()) {
        const updated = await api.addWorkspace(manual.trim());
        setSettings(updated);
        await createSession({ workDir: manual.trim(), mode: 'san' });
      } else if (err instanceof Error && !err.message.includes('web mode')) {
        setErrorBanner(err.message);
      }
    }
  }, [activeSession?.workDir, createSession, projects]);

  const handleRemoveProject = useCallback(
    async (dirPath: string) => {
      setOpenMenu(null);
      const projectSessions = sessions.filter((s) => s.workDir === dirPath);
      for (const s of projectSessions) {
        await closeSession(s.id);
      }
      const updated = await api.removeWorkspace(dirPath).catch(() => null);
      if (updated) setSettings(updated);
    },
    [closeSession, sessions],
  );

  const handleAttachImage = useCallback(async () => {
    if (!activeSession) return;
    try {
      const res = await api.pickImage(activeSession.workDir);
      if (!res.cancelled && res.path) {
        window.dispatchEvent(
          new CustomEvent('san:insert-input', {
            detail: { text: `${quotePath(res.path)} ` },
          }),
        );
      }
    } catch {
      // Fallback: trigger San's native clipboard image paste (Ctrl+V)
      window.dispatchEvent(new CustomEvent('san:insert-input', { detail: { ctrlV: true } }));
    }
  }, [activeSession]);

  const handleOpenInspector = useCallback(async (dirPath?: string) => {
    const target = dirPath ?? activeSession?.workDir ?? projects[0]?.path;
    if (!target) return;
    setOpenMenu(null);
    setErrorBanner(null);
    try {
      await api.openInspector(target);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to open SAN Inspector');
    }
  }, [activeSession?.workDir, projects]);

  const handleToggleLightDark = useCallback(() => {
    const nextTheme = theme.kind === 'light' ? 'obsidian' : 'bright-white';
    void updateSettings({ theme: nextTheme });
  }, [theme.kind, updateSettings]);

  const handleUpdateSan = useCallback(async () => {
    const res = await api.updateSan();
    setSanStatus(res.san);
    if (res.san.found && sessions.length === 0) {
      const cfg = await api.getConfig();
      await createSession({ workDir: cfg.workspaces[0]?.path, mode: 'san' });
    }
    return res.result.output || `Updated to ${res.san.version}`;
  }, [createSession, sessions.length]);

  // Initial bootstrap: load settings, check san, auto-launch first san session
  useEffect(() => {
    if (bootstrappedRef.current) return;
    bootstrappedRef.current = true;

    const boot = async () => {
      try {
        const bootInfo = await api.init();
        setPlatform(bootInfo.platform);

        const [health, cfg, existing] = await Promise.all([
          api.health(),
          api.getConfig(),
          api.listSessions(),
        ]);
        const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
        setSystemDark(prefersDark);
        const resolved = resolveTheme(cfg.theme, prefersDark);
        setSanStatus(health.san);
        setSettings(cfg);
        if (cfg.theme === AUTO_THEME_ID) {
          await api.setThemeScheme(resolved.kind === 'dark').catch(() => {});
        }

        if (existing.sessions.length > 0) {
          for (const s of existing.sessions) {
            sessionReadyAtRef.current[s.id] = performance.now() + 2000;
          }
          setSessions(existing.sessions);
          setActiveId(existing.sessions[0].id);
        } else if (health.san.found) {
          const savedList = (cfg.lastSessions ?? []).slice(0, 8);
          const recentCache = new Map<string, SanSessionSummary[]>();
          const getRecent = async (dir: string) => {
            if (!dir) return [];
            const hit = recentCache.get(dir);
            if (hit) return hit;
            const list = await api
              .recentSanSessions(dir)
              .then((r) => r.sessions)
              .catch(() => []);
            recentCache.set(dir, list);
            return list;
          };

          if (savedList.length > 0) {
            const restored: SessionInfo[] = [];
            const usedSanCountByDir = new Map<string, number>();
            const claimedResumeIds = new Set<string>();
            for (const spec of savedList) {
              const dir = spec.workDir || cfg.workspaces[0]?.path || '';
              if (spec.mode === 'shell' || spec.mode === 'desk') {
                try {
                  const created = await api.createSession({
                    title: spec.title || (spec.mode === 'desk' ? 'Desk' : 'Shell'),
                    workDir: dir || undefined,
                    mode: spec.mode,
                  });
                  sessionReadyAtRef.current[created.id] = performance.now() + 3500;
                  restored.push(created);
                } catch {
                  // Skip invalid saved session
                }
                continue;
              }

              const recent = await getRecent(dir);
              const idxInDir = usedSanCountByDir.get(dir) ?? 0;
              usedSanCountByDir.set(dir, idxInDir + 1);

              let mode: SessionMode = 'san';
              let resumeId = spec.resumeId || '';
              let matchedSummary: SanSessionSummary | undefined;

              if (resumeId) {
                matchedSummary = recent.find((r) => r.id === resumeId);
                if (matchedSummary) {
                  mode = 'resume';
                  claimedResumeIds.add(resumeId);
                } else {
                  resumeId = '';
                }
              }
              if (!resumeId && idxInDir === 0) {
                mode = 'continue';
                matchedSummary = recent.find((r) => !claimedResumeIds.has(r.id));
                if (matchedSummary) {
                  resumeId = matchedSummary.id;
                  claimedResumeIds.add(resumeId);
                }
              } else if (!resumeId) {
                matchedSummary = recent.find((r) => !claimedResumeIds.has(r.id));
                if (matchedSummary) {
                  mode = 'resume';
                  resumeId = matchedSummary.id;
                  claimedResumeIds.add(resumeId);
                }
              }

              const title = !isGenericSessionTitle(spec.title)
                ? spec.title
                : formatSummaryTitle(matchedSummary) ||
                  pickSessionCodename(restored.map((r) => r.title));

              try {
                const created = await api.createSession({
                  title,
                  workDir: dir || undefined,
                  mode,
                  resumeId: resumeId || undefined,
                });
                if (!isGenericSessionTitle(spec.title)) {
                  manualRenamedRef.current.add(created.id);
                }
                sessionReadyAtRef.current[created.id] = performance.now() + 3500;
                restored.push(created);
              } catch {
                // Skip invalid saved session
              }
            }
            if (restored.length > 0) {
              const idx = Math.min(
                Math.max(0, cfg.activeSessionIndex ?? 0),
                restored.length - 1,
              );
              setSessions(restored);
              setActiveId(restored[idx].id);
            }
          } else {
            const firstDir = cfg.workspaces[0]?.path || '';
            const recent = await getRecent(firstDir);
            const first = await api.createSession({
              title: formatSummaryTitle(recent[0]) || pickSessionCodename([]),
              workDir: firstDir || undefined,
              mode: 'continue',
              resumeId: recent[0]?.id,
            });
            sessionReadyAtRef.current[first.id] = performance.now() + 3000;
            setSessions([first]);
            setActiveId(first.id);
          }
        }
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'Initialization failed');
      } finally {
        setReady(true);
      }
    };
    void boot();
  }, []);

  // Close project context popover on outside click or Escape
  useEffect(() => {
    if (!openMenu) return;
    const close = () => setOpenMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [openMenu]);

  // Listen for OS light/dark changes (powers System Auto theme)
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => {
      setSystemDark(e.matches);
      if (settingsRef.current.theme === AUTO_THEME_ID) {
        void api.setThemeScheme(e.matches).catch(() => {});
      }
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Clear unread/streaming indicator when switching to a session
  useEffect(() => {
    if (activeId) {
      clearSessionActivity(activeId);
    }
  }, [activeId, clearSessionActivity]);

  // Auto-sync real conversation title & resumeId once user sends first message in an auto-named session
  useEffect(() => {
    if (!ready || !activeSession || activeSession.mode === 'shell' || activeSession.mode === 'desk') return;
    if (manualRenamedRef.current.has(activeSession.id)) return;
    if (!isGenericSessionTitle(activeSession.title)) return;

    const targetId = activeSession.id;
    const workDir = activeSession.workDir;
    const currentResumeId = activeSession.resumeId;
    if (!workDir) return;

    let cancelled = false;
    const checkTitle = async () => {
      try {
        const { sessions: recent } = await api.recentSanSessions(workDir);
        if (cancelled || recent.length === 0) return;

        const baseline = preExistingSanIdsRef.current.get(targetId);
        let match: SanSessionSummary | undefined;
        if (currentResumeId) {
          match = recent.find((r) => r.id === currentResumeId);
        } else if (baseline) {
          match = recent.find((r) => !baseline.has(r.id));
        } else {
          match = recent[0];
        }

        const nextTitle = formatSummaryTitle(match);
        if (!match || !nextTitle) return;

        setSessions((prev) =>
          prev.map((s) =>
            s.id === targetId && !manualRenamedRef.current.has(targetId)
              ? { ...s, title: nextTitle, resumeId: s.resumeId || match.id }
              : s,
          ),
        );
        void api.renameSession(targetId, nextTitle).catch(() => {});
      } catch {
        // Ignore transient poll errors
      }
    };

    const timer = window.setInterval(() => void checkTitle(), 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [ready, activeSession?.id, activeSession?.mode, activeSession?.title, activeSession?.workDir, activeSession?.resumeId]);

  // Persist open sessions & active tab for seamless continuity on next launch
  useEffect(() => {
    if (!ready) return;
    if (snapshotTimerRef.current !== null) {
      window.clearTimeout(snapshotTimerRef.current);
    }
    snapshotTimerRef.current = window.setTimeout(() => {
      snapshotTimerRef.current = null;
      const activeIdx = Math.max(
        0,
        sessions.findIndex((s) => s.id === activeId),
      );
      void api
        .saveSessionSnapshot(
          sessions.map((s) => ({
            title: s.title,
            workDir: s.workDir,
            mode: s.mode,
            resumeId: s.resumeId,
          })),
          activeIdx,
        )
        .catch(() => {});
    }, 350);
    return () => {
      if (snapshotTimerRef.current !== null) {
        window.clearTimeout(snapshotTimerRef.current);
      }
    };
  }, [ready, sessions, activeId]);

  // Sync document color-scheme with theme
  useEffect(() => {
    document.documentElement.style.colorScheme = theme.kind;
  }, [theme.kind]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = platform === 'darwin' ? e.metaKey : e.ctrlKey;
      if (!mod) return;
      const key = e.key.toLowerCase();

      if (key === 't') {
        e.preventDefault();
        void createSession({ mode: 'san' });
      } else if (key === 'd' && e.shiftKey) {
        e.preventDefault();
        void createSession({ mode: 'desk' });
      } else if (key === 'w' && activeId) {
        e.preventDefault();
        void closeSession(activeId);
      } else if (key === 'b') {
        e.preventDefault();
        void updateSettings({ sidebarOpen: !settings.sidebarOpen });
      } else if (key === ',') {
        e.preventDefault();
        setSettingsOpen((o) => !o);
      } else if (key === '=' || key === '+') {
        e.preventDefault();
        void updateSettings({ fontSize: Math.min(24, settings.fontSize + 1) });
      } else if (key === '-') {
        e.preventDefault();
        void updateSettings({ fontSize: Math.max(11, settings.fontSize - 1) });
      } else if (key === '0') {
        e.preventDefault();
        void updateSettings({ fontSize: 14 });
      } else if (key >= '1' && key <= '9') {
        const idx = Number(key) - 1;
        if (idx < sessions.length) {
          e.preventDefault();
          setActiveId(sessions[idx].id);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeId, closeSession, createSession, platform, sessions, settings.fontSize, settings.sidebarOpen, updateSettings]);

  const isMac = platform === 'darwin';
  const hoverBg = theme.kind === 'dark' ? 'hover:bg-white/8' : 'hover:bg-black/5';

  return (
    <div
      className="w-screen h-screen flex flex-row overflow-hidden"
      style={{ backgroundColor: theme.chromeBg, color: theme.text }}
    >
      {/* Full-Height Native macOS Split Sidebar */}
      {settings.sidebarOpen && (
        <aside
          className="select-none w-60 shrink-0 border-r flex flex-col min-h-0"
          style={{ backgroundColor: theme.sidebarBg, borderColor: theme.border }}
        >
          {/* Sidebar Top Titlebar Strip (aligned with macOS traffic lights) */}
          <div
            className={`app-drag h-12 shrink-0 flex items-center justify-end pr-2.5 ${
              isMac ? 'pl-[88px]' : 'pl-3'
            }`}
          >
            <button
              type="button"
              onClick={() => updateSettings({ sidebarOpen: false })}
              className={`app-no-drag p-1.5 rounded-lg cursor-pointer transition-colors ${hoverBg}`}
              style={{ color: theme.textMuted }}
              title={`Collapse Sidebar (${isMac ? '⌘B' : 'Ctrl+B'})`}
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          </div>

          {/* Project -> Sessions Tree */}
          <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-1">
            <div
              className="px-2 pt-0.5 pb-1 text-[10px] font-semibold uppercase tracking-wider flex items-center justify-between"
              style={{ color: theme.textMuted }}
            >
              <span>Projects</span>
              <button
                type="button"
                onClick={() => void handleAddProject()}
                className={`p-1 rounded-md cursor-pointer transition-colors ${hoverBg}`}
                style={{ color: theme.textMuted }}
                title="Add project folder…"
              >
                <FolderPlus className="w-3.5 h-3.5" />
              </button>
            </div>

            {projects.map((project) => {
              const projSessions = sessionsByProject.get(project.path) ?? [];
              const collapsed = !!collapsedDirs[project.path];
              const isMenuOpen = openMenu?.path === project.path;
              const projHasUnread =
                collapsed && projSessions.some((s) => activityMap[s.id] === 'unread');
              const projHasStreaming =
                collapsed &&
                !projHasUnread &&
                projSessions.some((s) => activityMap[s.id] === 'streaming');

              return (
                <div key={project.path} className="relative">
                  {/* Project Header Row */}
                  <div
                    onClick={() => {
                      if (projSessions.length === 0) {
                        void createSession({ workDir: project.path, mode: 'continue' });
                      } else {
                        setCollapsedDirs((prev) => ({
                          ...prev,
                          [project.path]: !prev[project.path],
                        }));
                      }
                    }}
                    className={`group h-8 flex items-center gap-1.5 px-2 rounded-lg cursor-pointer transition-colors ${hoverBg}`}
                    title={project.path}
                  >
                    <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0" style={{ color: theme.textMuted }}>
                      {projSessions.length > 0 ? (
                        collapsed ? (
                          <ChevronRight className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )
                      ) : (
                        <Folder className="w-3.5 h-3.5" />
                      )}
                    </span>
                    {projSessions.length > 0 && (
                      <Folder className="w-3.5 h-3.5 shrink-0" style={{ color: theme.textMuted }} />
                    )}
                    <span className="text-xs font-medium truncate flex-1">{project.name}</span>
                    {projHasUnread && (
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: '#f59e0b' }}
                      />
                    )}
                    {projHasStreaming && (
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0 animate-pulse"
                        style={{ backgroundColor: '#16a34a' }}
                      />
                    )}

                    <div
                      className={`flex items-center gap-0.5 shrink-0 transition-opacity duration-150 ${
                        isMenuOpen
                          ? 'opacity-100 pointer-events-auto'
                          : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void createSession({ workDir: project.path, mode: 'san' });
                        }}
                        className={`p-1 rounded-md cursor-pointer ${hoverBg}`}
                        style={{ color: theme.textMuted }}
                        title={`New session in ${project.name}`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isMenuOpen) {
                            setOpenMenu(null);
                            return;
                          }
                          const rect = e.currentTarget.getBoundingClientRect();
                          const menuH = 224;
                          const top =
                            rect.bottom + 6 + menuH > window.innerHeight
                              ? Math.max(8, rect.top - menuH - 6)
                              : rect.bottom + 6;
                          const left = Math.min(rect.left, window.innerWidth - 190);
                          setOpenMenu({ path: project.path, top, left });
                        }}
                        className={`p-1 rounded-md cursor-pointer ${hoverBg}`}
                        style={{ color: theme.textMuted }}
                        title="More actions"
                      >
                        <MoreHorizontal className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Sessions nested under this Project */}
                  {!collapsed && projSessions.length > 0 && (
                    <div
                      className="ml-3.5 pl-2.5 mt-0.5 mb-1.5 space-y-0.5 border-l"
                      style={{ borderColor: theme.border }}
                    >
                      {projSessions.map((s) => {
                        const isActive = s.id === activeId;
                        const activity = isActive ? undefined : activityMap[s.id];
                        const isEditingRow =
                          editingSession?.id === s.id && editingSession.location === 'sidebar';
                        const globalIdx = sessions.findIndex((item) => item.id === s.id);
                        const dotColor =
                          s.status !== 'running'
                            ? theme.textMuted
                            : activity === 'unread'
                              ? '#f59e0b'
                              : '#16a34a';
                        return (
                          <div
                            key={s.id}
                            onClick={() => {
                              if (!isEditingRow) setActiveId(s.id);
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              startRenameSession(s, 'sidebar');
                            }}
                            className={`group h-8 flex items-center gap-2 px-2 rounded-lg cursor-pointer transition-colors ${
                              isActive ? '' : hoverBg
                            }`}
                            style={{
                              backgroundColor: isActive ? theme.surfaceBg : 'transparent',
                              color: isActive || activity === 'unread' ? theme.text : theme.textMuted,
                            }}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                activity === 'streaming' ? 'animate-pulse' : ''
                              }`}
                              style={{
                                backgroundColor: dotColor,
                                opacity: s.status !== 'running' ? 0.45 : 1,
                              }}
                              title={
                                activity === 'unread'
                                  ? 'New activity'
                                  : activity === 'streaming'
                                    ? 'Running in background'
                                    : undefined
                              }
                            />

                            {isEditingRow ? (
                              <input
                                type="text"
                                autoFocus
                                value={editingTitle}
                                onClick={(e) => e.stopPropagation()}
                                onFocus={(e) => e.currentTarget.select()}
                                onChange={(e) => setEditingTitle(e.target.value)}
                                onBlur={() => void commitRenameSession()}
                                onKeyDown={(e) => {
                                  e.stopPropagation();
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void commitRenameSession();
                                  } else if (e.key === 'Escape') {
                                    e.preventDefault();
                                    cancelRenameSession();
                                  }
                                }}
                                className="h-6 flex-1 min-w-0 px-1.5 rounded-md border text-xs font-medium outline-none"
                                style={{
                                  backgroundColor: theme.chromeBg,
                                  borderColor: theme.accent,
                                  color: theme.text,
                                }}
                              />
                            ) : (
                              <>
                                <span
                                  className="text-xs font-medium truncate flex-1"
                                  title="Double-click to rename"
                                >
                                  {s.title}
                                </span>

                                <div className="relative w-[62px] h-6 flex items-center justify-end shrink-0">
                                  {globalIdx >= 0 && globalIdx < 9 && (
                                    <span className="absolute right-0.5 text-[10px] font-mono opacity-45 pointer-events-none transition-opacity duration-150 group-hover:opacity-0">
                                      {isMac ? `⌘${globalIdx + 1}` : `^${globalIdx + 1}`}
                                    </span>
                                  )}

                                  <div className="flex items-center gap-0.5 opacity-0 pointer-events-none transition-opacity duration-150 group-hover:opacity-100 group-hover:pointer-events-auto">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        startRenameSession(s, 'sidebar');
                                      }}
                                      className={`p-1 rounded-md cursor-pointer ${hoverBg}`}
                                      title="Rename"
                                    >
                                      <Pencil className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void restartSession(s.id);
                                      }}
                                      className={`p-1 rounded-md cursor-pointer ${hoverBg}`}
                                      title="Restart"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void closeSession(s.id);
                                      }}
                                      className={`p-1 rounded-md cursor-pointer ${hoverBg}`}
                                      title="Close"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                </div>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Minimal Bottom Runtime Footer */}
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className={`px-3.5 py-2.5 border-t flex items-center justify-between text-[11px] cursor-pointer transition-colors ${hoverBg}`}
            style={{ borderColor: theme.border, color: theme.textMuted }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: sanStatus?.found ? '#16a34a' : '#dc2626' }}
              />
              <span className="truncate font-mono">
                {sanStatus?.found ? `SAN ${sanStatus.version || ''}` : 'Install SAN…'}
              </span>
            </div>
            <span className="text-[10px] opacity-65 shrink-0">Ghostty VT</span>
          </button>
        </aside>
      )}

      {/* Right Main Column (Titlebar + Terminal Viewport) */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        {/* Main Pane Top Titlebar */}
        <header
          className={`app-drag select-none h-12 shrink-0 flex items-center justify-between gap-3 pr-3.5 border-b ${
            !settings.sidebarOpen && isMac ? 'pl-[92px]' : 'pl-4'
          }`}
          style={{ backgroundColor: theme.chromeBg, borderColor: theme.border }}
        >
          <div className="app-no-drag flex items-center gap-2.5 min-w-0">
            {!settings.sidebarOpen && (
              <>
                <button
                  type="button"
                  onClick={() => updateSettings({ sidebarOpen: true })}
                  className={`p-1.5 rounded-lg border cursor-pointer transition-colors ${hoverBg}`}
                  style={{
                    backgroundColor: theme.surfaceBg,
                    borderColor: theme.border,
                    color: theme.text,
                  }}
                  title={`Show Sidebar (${isMac ? '⌘B' : 'Ctrl+B'})`}
                >
                  <PanelLeftOpen className="w-4 h-4" />
                </button>
                <span
                  className="h-4 w-px shrink-0"
                  style={{ backgroundColor: theme.border }}
                />
              </>
            )}

            <SanLogo dark={theme.kind === 'dark'} className="w-4 h-4 shrink-0" />

            {activeSession ? (
              <div className="flex items-center gap-1.5 min-w-0 text-xs">
                <span className="font-semibold truncate max-w-[160px]" title={activeSession.workDir}>
                  {folderName(activeSession.workDir)}
                </span>
                <span style={{ color: theme.textMuted }}>/</span>
                {editingSession?.id === activeSession.id && editingSession.location === 'header' ? (
                  <input
                    type="text"
                    autoFocus
                    value={editingTitle}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => setEditingTitle(e.target.value)}
                    onBlur={() => void commitRenameSession()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void commitRenameSession();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        cancelRenameSession();
                      }
                    }}
                    className="h-6 w-40 px-1.5 rounded-md border text-xs outline-none"
                    style={{
                      backgroundColor: theme.surfaceBg,
                      borderColor: theme.accent,
                      color: theme.text,
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => startRenameSession(activeSession, 'header')}
                    className={`px-1.5 py-0.5 rounded-md truncate max-w-[200px] cursor-pointer transition-colors ${hoverBg}`}
                    style={{ color: theme.textMuted }}
                    title="Click to rename session"
                  >
                    {activeSession.title}
                  </button>
                )}
              </div>
            ) : (
              <span className="text-xs font-semibold tracking-[0.06em]">SAN</span>
            )}
          </div>

          <div className="app-no-drag flex items-center gap-1 shrink-0">
            {activeSession && (
              <button
                type="button"
                onClick={() => void handleAttachImage()}
                className={`p-1.5 rounded-lg cursor-pointer transition-colors ${hoverBg}`}
                style={{ color: theme.textMuted }}
                title={`Attach Image file (or press ${isMac ? '⌘V' : 'Ctrl+V'} to paste screenshot)`}
              >
                <ImagePlus className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => void createSession({ mode: 'desk' })}
              className={`p-1.5 rounded-lg cursor-pointer transition-colors ${hoverBg}`}
              style={{ color: theme.textMuted }}
              title={`Open Session Desk (${isMac ? '⌘⇧D' : 'Ctrl+⇧D'})`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => void createSession({ mode: 'san' })}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${hoverBg}`}
              style={{ borderColor: theme.border, color: theme.text }}
              title={`New Session in current folder (${isMac ? '⌘T' : 'Ctrl+T'})`}
            >
              <Plus className="w-3.5 h-3.5" style={{ color: theme.textMuted }} />
              <span className="hidden sm:inline">New</span>
            </button>

            <button
              type="button"
              onClick={handleToggleLightDark}
              className={`p-1.5 rounded-lg cursor-pointer transition-colors ${hoverBg}`}
              style={{ color: theme.textMuted }}
              title={theme.kind === 'light' ? 'Switch to Dark Theme' : 'Switch to Bright White Theme'}
            >
              {theme.kind === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className={`p-1.5 rounded-lg cursor-pointer transition-colors ${hoverBg}`}
              style={{ color: theme.textMuted }}
              title={`Appearance & Runtime (${isMac ? '⌘,' : 'Ctrl+,'})`}
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Main Terminal Viewport */}
        <main className="relative flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {errorBanner && (
            <div
              className="px-4 py-2 text-xs flex items-center justify-between border-b shrink-0"
              style={{
                backgroundColor: 'rgba(220, 38, 38, 0.08)',
                borderColor: 'rgba(220, 38, 38, 0.2)',
                color: '#dc2626',
              }}
            >
              <span>{errorBanner}</span>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                className="p-0.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {!ready ? (
            <div
              className="flex-1 flex items-center justify-center text-xs"
              style={{ backgroundColor: theme.terminal.background, color: theme.textMuted }}
            >
              Starting Ghostty VT runtime…
            </div>
          ) : sessions.length === 0 ? (
            <WelcomeScreen
              theme={theme}
              sanStatus={sanStatus}
              workspaces={projects}
              onStartSession={(opts) => void createSession(opts)}
              onPickDirectory={() => void handleAddProject()}
              onInstallSan={handleUpdateSan}
            />
          ) : (
            sessions.map((s) => (
              <GhosttyPane
                key={`${s.id}-${restartCounts[s.id] ?? 0}`}
                session={s}
                active={s.id === activeId}
                suspended={settingsOpen}
                theme={theme}
                settings={settings}
                platform={platform}
                onExit={handleSessionExit}
                onRestart={(id) => void restartSession(id)}
                onClose={(id) => void closeSession(id)}
                onAttachImage={() => void handleAttachImage()}
                onActivity={handleSessionActivity}
                onAttention={handleSessionAttention}
              />
            ))
          )}
        </main>
      </div>

      {/* Fixed-Position Floating Project Context Menu (never clipped by sidebar scroll) */}
      {openMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-44 py-1 rounded-xl border shadow-xl text-xs"
          style={{
            top: `${openMenu.top}px`,
            left: `${openMenu.left}px`,
            backgroundColor: theme.chromeBg,
            borderColor: theme.border,
            color: theme.text,
          }}
        >
          <button
            type="button"
            onClick={() => void createSession({ workDir: openMenu.path, mode: 'continue' })}
            className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer ${hoverBg}`}
          >
            <History className="w-3.5 h-3.5" style={{ color: theme.textMuted }} />
            <span>Continue latest</span>
          </button>
          <button
            type="button"
            onClick={() => void createSession({ workDir: openMenu.path, mode: 'resume' })}
            className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer ${hoverBg}`}
          >
            <History className="w-3.5 h-3.5" style={{ color: theme.textMuted }} />
            <span>Resume history…</span>
          </button>
          <button
            type="button"
            onClick={() => void createSession({ workDir: openMenu.path, mode: 'desk' })}
            className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer ${hoverBg}`}
          >
            <LayoutGrid className="w-3.5 h-3.5" style={{ color: theme.textMuted }} />
            <span>Open Session Desk</span>
          </button>
          <button
            type="button"
            onClick={() => void handleOpenInspector(openMenu.path)}
            className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer ${hoverBg}`}
          >
            <Activity className="w-3.5 h-3.5" style={{ color: theme.textMuted }} />
            <span>Open Inspector</span>
          </button>
          <button
            type="button"
            onClick={() => void createSession({ workDir: openMenu.path, mode: 'shell' })}
            className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer ${hoverBg}`}
          >
            <TerminalIcon className="w-3.5 h-3.5" style={{ color: theme.textMuted }} />
            <span>Open shell</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const target = openMenu.path;
              setOpenMenu(null);
              void api.openPath(target);
            }}
            className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer ${hoverBg}`}
          >
            <FolderOpen className="w-3.5 h-3.5" style={{ color: theme.textMuted }} />
            <span>{isMac ? 'Reveal in Finder' : platform === 'windows' ? 'Open in Explorer' : 'Open folder'}</span>
          </button>
          {projects.length > 1 && (
            <>
              <div className="my-1 border-t" style={{ borderColor: theme.border }} />
              <button
                type="button"
                onClick={() => void handleRemoveProject(openMenu.path)}
                className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer text-red-500 ${hoverBg}`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove folder</span>
              </button>
            </>
          )}
        </div>
      )}

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => {
          setSettingsOpen(false);
          requestAnimationFrame(() => window.dispatchEvent(new Event('san:focus-terminal')));
        }}
        theme={theme}
        systemDark={systemDark}
        settings={settings}
        sanStatus={sanStatus}
        onUpdateSettings={(patch) => {
          void updateSettings(patch);
          if (patch.sanBinaryPath !== undefined) {
            void refreshHealth();
          }
        }}
        onUpdateSan={handleUpdateSan}
      />
    </div>
  );
}
