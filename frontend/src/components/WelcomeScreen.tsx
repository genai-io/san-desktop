import { useState } from 'react';
import { Download, Folder, FolderPlus, RefreshCw } from 'lucide-react';
import type { SanStatus, SessionMode, Workspace } from '../lib/api';
import type { AppTheme } from '../themes/palettes';
import { SanLogo } from './SanLogo';

interface WelcomeScreenProps {
  theme: AppTheme;
  sanStatus: SanStatus | null;
  workspaces: Workspace[];
  onStartSession: (opts: { workDir?: string; mode: SessionMode }) => void;
  onPickDirectory: () => void;
  onInstallSan: () => Promise<string>;
}

export function WelcomeScreen({
  theme,
  sanStatus,
  workspaces,
  onStartSession,
  onPickDirectory,
  onInstallSan,
}: WelcomeScreenProps) {
  const [installing, setInstalling] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);

  const handleInstall = async () => {
    setInstalling(true);
    setInstallError(null);
    try {
      await onInstallSan();
    } catch (err) {
      setInstallError(err instanceof Error ? err.message : 'Failed to install san');
    } finally {
      setInstalling(false);
    }
  };

  return (
    <div
      className="flex-1 flex items-center justify-center p-8 overflow-y-auto"
      style={{ backgroundColor: theme.terminal.background, color: theme.text }}
    >
      <div className="w-full max-w-md space-y-6">
        <div className="space-y-2.5 text-center">
          <div
            className="mx-auto w-14 h-14 rounded-2xl flex items-center justify-center border shadow-xs"
            style={{
              backgroundColor: theme.sidebarBg,
              borderColor: theme.border,
            }}
          >
            <SanLogo dark={theme.kind === 'dark'} className="w-8 h-8" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">San</h1>
          <p className="text-xs" style={{ color: theme.textMuted }}>
            Choose a project folder to start a new session
          </p>
        </div>

        {!sanStatus?.found ? (
          <div
            className="p-5 rounded-2xl border space-y-4"
            style={{ backgroundColor: theme.sidebarBg, borderColor: theme.border }}
          >
            <div className="space-y-1">
              <div className="text-sm font-medium">Install San Runtime</div>
              <p className="text-xs leading-relaxed" style={{ color: theme.textMuted }}>
                No local <code className="font-mono">san</code> binary was found yet. Click below to
                download the latest official release directly from GitHub.
              </p>
            </div>
            <button
              type="button"
              disabled={installing}
              onClick={handleInstall}
              className="w-full py-2.5 px-4 rounded-xl text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer transition-opacity hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: theme.accent, color: theme.accentFg }}
            >
              {installing ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              {installing ? 'Downloading San…' : 'Download & Install San'}
            </button>
            {installError && (
              <div className="text-xs text-red-500 font-mono break-words">{installError}</div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <button
              type="button"
              onClick={onPickDirectory}
              className="w-full py-2.5 px-4 rounded-xl text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer transition-opacity hover:opacity-90"
              style={{ backgroundColor: theme.accent, color: theme.accentFg }}
            >
              <FolderPlus className="w-4 h-4" />
              Open Project Folder…
            </button>

            {workspaces.length > 0 && (
              <div
                className="rounded-2xl border overflow-hidden divide-y"
                style={{
                  backgroundColor: theme.sidebarBg,
                  borderColor: theme.border,
                }}
              >
                {workspaces.slice(0, 6).map((ws) => (
                  <button
                    key={ws.path}
                    type="button"
                    onClick={() => onStartSession({ workDir: ws.path, mode: 'san' })}
                    className="w-full px-4 py-3 flex items-center gap-3 text-left cursor-pointer transition-opacity hover:opacity-80"
                    style={{ borderColor: theme.border }}
                  >
                    <Folder className="w-4 h-4 shrink-0" style={{ color: theme.accent }} />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium truncate">{ws.name}</div>
                      <div className="text-[11px] font-mono truncate" style={{ color: theme.textMuted }}>
                        {ws.path}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
