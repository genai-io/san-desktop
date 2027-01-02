export interface BootstrapInfo {
  apiBase: string;
  wsBase: string;
  token: string;
  platform: string;
  arch: string;
}

export interface SanStatus {
  found: boolean;
  path: string;
  source: string;
  version: string;
  buildInfo: string;
  os: string;
  arch: string;
  voiceBackend?: string;
}

export interface Workspace {
  id: string;
  name: string;
  path: string;
  lastUsed: number;
}

export interface SavedSession {
  title: string;
  workDir: string;
  mode: SessionMode;
  resumeId?: string;
}

export interface SanSessionSummary {
  id: string;
  title: string;
  lastPrompt: string;
  messages: number;
  lastActive: number;
}

export interface Settings {
  theme: string;
  fontFamily: string;
  fontSize: number;
  padding: number;
  cursorStyle: 'bar' | 'block' | 'underline';
  cursorBlink: boolean;
  sidebarOpen: boolean;
  defaultYolo: boolean;
  sanBinaryPath: string;
  defaultPersona: string;
  workspaces: Workspace[];
  windowWidth?: number;
  windowHeight?: number;
  lastSessions?: SavedSession[];
  activeSessionIndex?: number;
}

export type SessionMode = 'san' | 'continue' | 'resume' | 'desk' | 'shell';

export interface SessionInfo {
  id: string;
  title: string;
  workDir: string;
  mode: SessionMode;
  resumeId?: string;
  persona: string;
  status: 'running' | 'exited';
  exitCode: number;
  createdAt: number;
  cols: number;
  rows: number;
}

export interface Persona {
  name: string;
  source: string;
}

export interface UpdateResult {
  updated: boolean;
  version: string;
  path: string;
  output: string;
}

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  releaseURL: string;
}

class ApiClient {
  private bootstrap: BootstrapInfo | null = null;

  async init(): Promise<BootstrapInfo> {
    if (this.bootstrap) return this.bootstrap;
    const res = await fetch('/__san_bootstrap.json', { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`Failed to load bootstrap metadata (${res.status})`);
    }
    this.bootstrap = (await res.json()) as BootstrapInfo;
    return this.bootstrap;
  }

  getBootstrap(): BootstrapInfo {
    if (!this.bootstrap) {
      throw new Error('ApiClient not initialized');
    }
    return this.bootstrap;
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const info = await this.init();
    const res = await fetch(`${info.apiBase}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${info.token}`,
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : {};
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data as T;
  }

  health(): Promise<{ ok: boolean; san: SanStatus }> {
    return this.request('/api/health');
  }

  getConfig(): Promise<Settings> {
    return this.request('/api/config');
  }

  saveConfig(next: Settings): Promise<Settings> {
    return this.request('/api/config', {
      method: 'PUT',
      body: JSON.stringify(next),
    });
  }

  setThemeScheme(dark: boolean): Promise<{ ok: boolean }> {
    return this.request('/api/theme-scheme', {
      method: 'POST',
      body: JSON.stringify({ dark }),
    });
  }

  saveSessionSnapshot(sessions: SavedSession[], activeIndex: number): Promise<{ ok: boolean }> {
    return this.request('/api/sessions/snapshot', {
      method: 'PUT',
      body: JSON.stringify({ sessions, activeIndex }),
    });
  }

  addWorkspace(path: string): Promise<Settings> {
    return this.request('/api/workspaces', {
      method: 'POST',
      body: JSON.stringify({ path }),
    });
  }

  removeWorkspace(path: string): Promise<Settings> {
    return this.request('/api/workspaces', {
      method: 'DELETE',
      body: JSON.stringify({ path }),
    });
  }

  listPersonas(cwd: string): Promise<{ personas: Persona[] }> {
    return this.request(`/api/personas?cwd=${encodeURIComponent(cwd)}`);
  }

  updateSan(): Promise<{ result: UpdateResult; san: SanStatus }> {
    return this.request('/api/san/update', { method: 'POST' });
  }

  recentSanSessions(cwd: string): Promise<{ sessions: SanSessionSummary[] }> {
    return this.request(`/api/san/sessions?cwd=${encodeURIComponent(cwd)}`);
  }

  openInspector(workDir: string): Promise<{ url: string }> {
    return this.request('/api/san/inspector', {
      method: 'POST',
      body: JSON.stringify({ workDir }),
    });
  }

  pickDirectory(defaultDir?: string): Promise<{ cancelled: boolean; path: string; settings?: Settings }> {
    return this.request('/api/dialog/directory', {
      method: 'POST',
      body: JSON.stringify({ defaultDir: defaultDir ?? '' }),
    });
  }

  pickImage(defaultDir?: string): Promise<{ cancelled: boolean; path: string }> {
    return this.request('/api/dialog/image', {
      method: 'POST',
      body: JSON.stringify({ defaultDir: defaultDir ?? '' }),
    });
  }

  openExternalURL(url: string): Promise<{ ok: boolean }> {
    return this.request('/api/open-url', {
      method: 'POST',
      body: JSON.stringify({ url }),
    });
  }

  openPath(path: string): Promise<{ ok: boolean }> {
    return this.request('/api/open-path', {
      method: 'POST',
      body: JSON.stringify({ path }),
    });
  }

  checkAppUpdate(): Promise<AppUpdateInfo> {
    return this.request('/api/app/update');
  }

  listSessions(): Promise<{ sessions: SessionInfo[] }> {
    return this.request('/api/sessions');
  }

  createSession(opts: {
    title?: string;
    workDir?: string;
    mode?: SessionMode;
    resumeId?: string;
    persona?: string;
    cols?: number;
    rows?: number;
  }): Promise<SessionInfo> {
    return this.request('/api/sessions', {
      method: 'POST',
      body: JSON.stringify(opts),
    });
  }

  closeSession(id: string): Promise<{ ok: boolean }> {
    return this.request(`/api/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  restartSession(id: string): Promise<SessionInfo> {
    return this.request(`/api/sessions/${encodeURIComponent(id)}/restart`, { method: 'POST' });
  }

  renameSession(id: string, title: string): Promise<SessionInfo> {
    return this.request(`/api/sessions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    });
  }

  sessionWebSocketURL(id: string): string {
    const info = this.getBootstrap();
    return `${info.wsBase}/ws/sessions/${encodeURIComponent(id)}?token=${encodeURIComponent(info.token)}`;
  }
}

export const api = new ApiClient();
