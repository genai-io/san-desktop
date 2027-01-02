import { useEffect, useState } from 'react';
import { ArrowUpRight, Check, ChevronDown, ChevronRight, Download, RefreshCw, X } from 'lucide-react';
import { api, type AppUpdateInfo, type SanStatus, type Settings } from '../lib/api';
import { AUTO_THEME_ID, FONT_PRESETS, THEMES, type AppTheme } from '../themes/palettes';
import { SanLogo } from './SanLogo';

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  theme: AppTheme;
  systemDark: boolean;
  settings: Settings;
  sanStatus: SanStatus | null;
  onUpdateSettings: (patch: Partial<Settings>) => void;
  onUpdateSan: () => Promise<string>;
}

export function SettingsDrawer({
  open,
  onClose,
  theme,
  systemDark,
  settings,
  sanStatus,
  onUpdateSettings,
  onUpdateSan,
}: SettingsDrawerProps) {
  const [updating, setUpdating] = useState(false);
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);
  const [customPath, setCustomPath] = useState(settings.sanBinaryPath);
  const [advancedOpen, setAdvancedOpen] = useState(Boolean(settings.sanBinaryPath));
  const [appUpdate, setAppUpdate] = useState<AppUpdateInfo | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    api
      .checkAppUpdate()
      .then((info) => {
        if (!cancelled) setAppUpdate(info);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  const handleUpdateClick = async () => {
    setUpdating(true);
    setUpdateMsg(null);
    try {
      const msg = await onUpdateSan();
      setUpdateMsg(msg || 'San is up to date.');
    } catch (err) {
      setUpdateMsg(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="flex-1 bg-black/25"
        onClick={onClose}
      />
      <aside
        className="w-[360px] max-w-[92vw] h-full border-l flex flex-col shadow-2xl overflow-hidden"
        style={{
          backgroundColor: theme.sidebarBg,
          borderColor: theme.border,
          color: theme.text,
        }}
      >
        <div
          className="h-12 px-5 flex items-center justify-between border-b shrink-0"
          style={{ borderColor: theme.border }}
        >
          <div className="flex items-center gap-2 text-sm font-medium">
            <SanLogo dark={theme.kind === 'dark'} className="w-4 h-4" />
            <span>Appearance & Runtime</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg cursor-pointer opacity-70 hover:opacity-100"
            style={{ backgroundColor: theme.surfaceBg }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6 text-xs">
          {/* Theme grid */}
          <section className="space-y-2.5">
            <div className="uppercase tracking-wider text-[10px] font-semibold" style={{ color: theme.textMuted }}>
              Theme
            </div>
            <button
              type="button"
              onClick={() => onUpdateSettings({ theme: AUTO_THEME_ID })}
              className="w-full flex items-center gap-2.5 p-2.5 rounded-xl border text-left cursor-pointer transition-all"
              style={{
                backgroundColor: theme.surfaceBg,
                borderColor: settings.theme === AUTO_THEME_ID ? theme.accent : theme.border,
                boxShadow: settings.theme === AUTO_THEME_ID ? `0 0 0 1px ${theme.accent}` : 'none',
              }}
            >
              <span
                className="w-4 h-4 rounded-full border shrink-0"
                style={{
                  background: 'linear-gradient(135deg, #ffffff 50%, #0d0f14 50%)',
                  borderColor: theme.border,
                }}
              />
              <span className="text-xs font-medium flex-1">Auto (Follow System)</span>
              <span className="text-[10px]" style={{ color: theme.textMuted }}>
                {systemDark ? 'Dark' : 'Light'}
              </span>
              {settings.theme === AUTO_THEME_ID && (
                <Check className="w-3.5 h-3.5 shrink-0" style={{ color: theme.accent }} />
              )}
            </button>
            <div className="grid grid-cols-2 gap-2">
              {THEMES.map((t) => {
                const selected = t.id === settings.theme;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onUpdateSettings({ theme: t.id })}
                    className="group relative flex items-center gap-2.5 p-2.5 rounded-xl border text-left cursor-pointer transition-all"
                    style={{
                      backgroundColor: t.terminal.background,
                      borderColor: selected ? t.accent : theme.border,
                      boxShadow: selected ? `0 0 0 1px ${t.accent}` : 'none',
                    }}
                  >
                    <div className="flex -space-x-1 shrink-0">
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-white/15"
                        style={{ backgroundColor: t.accent }}
                      />
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-white/15"
                        style={{ backgroundColor: t.terminal.green }}
                      />
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-white/15"
                        style={{ backgroundColor: t.terminal.magenta }}
                      />
                    </div>
                    <span
                      className="text-xs font-medium truncate flex-1"
                      style={{ color: t.text }}
                    >
                      {t.name}
                    </span>
                    {selected && (
                      <Check className="w-3.5 h-3.5 shrink-0" style={{ color: t.accent }} />
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Typography */}
          <section className="space-y-3">
            <div className="uppercase tracking-wider text-[10px] font-semibold" style={{ color: theme.textMuted }}>
              Typography & Layout
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px]" style={{ color: theme.textMuted }}>
                Font Family
              </label>
              <select
                value={settings.fontFamily}
                onChange={(e) => onUpdateSettings({ fontFamily: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border text-xs outline-none cursor-pointer"
                style={{
                  backgroundColor: theme.surfaceBg,
                  borderColor: theme.border,
                  color: theme.text,
                }}
              >
                {FONT_PRESETS.map((f) => (
                  <option key={f.label} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-[11px]">
                <span style={{ color: theme.textMuted }}>Font Size</span>
                <span className="font-mono">{settings.fontSize}px</span>
              </div>
              <input
                type="range"
                min={11}
                max={22}
                value={settings.fontSize}
                onChange={(e) => onUpdateSettings({ fontSize: Number(e.target.value) })}
                className="w-full accent-current cursor-pointer"
                style={{ color: theme.accent }}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-[11px]">
                <span style={{ color: theme.textMuted }}>Canvas Padding</span>
                <span className="font-mono">{settings.padding}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={32}
                step={2}
                value={settings.padding}
                onChange={(e) => onUpdateSettings({ padding: Number(e.target.value) })}
                className="w-full accent-current cursor-pointer"
                style={{ color: theme.accent }}
              />
            </div>

            <div className="space-y-1.5 pt-1">
              <span className="block text-[11px]" style={{ color: theme.textMuted }}>
                Cursor Style
              </span>
              <div
                className="grid grid-cols-3 p-0.5 rounded-lg border"
                style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border }}
              >
                {(['bar', 'block', 'underline'] as const).map((style) => (
                  <button
                    key={style}
                    type="button"
                    onClick={() => onUpdateSettings({ cursorStyle: style })}
                    className="py-1.5 rounded-md text-[11px] capitalize cursor-pointer transition-colors"
                    style={{
                      backgroundColor: settings.cursorStyle === style ? theme.accentSoft : 'transparent',
                      color: settings.cursorStyle === style ? theme.accent : theme.textMuted,
                    }}
                  >
                    {style}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* SAN Runtime */}
          <section className="space-y-3 pt-2 border-t" style={{ borderColor: theme.border }}>
            <div className="uppercase tracking-wider text-[10px] font-semibold" style={{ color: theme.textMuted }}>
              SAN Runtime & Ghostty VT
            </div>

            <div
              className="p-3 rounded-xl border space-y-2"
              style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border }}
            >
              <div className="flex items-center justify-between">
                <span className="font-medium">
                  {sanStatus?.found ? `SAN ${sanStatus.version || ''}` : 'SAN not installed'}
                </span>
                <span
                  className="px-2 py-0.5 rounded-full text-[10px] uppercase tracking-wide font-medium"
                  style={{
                    backgroundColor: sanStatus?.found ? 'rgba(52, 211, 153, 0.14)' : 'rgba(248, 113, 113, 0.14)',
                    color: sanStatus?.found ? '#34d399' : '#f87171',
                  }}
                >
                  {sanStatus?.source || 'checking'}
                </span>
              </div>
              {sanStatus?.path && (
                <div className="font-mono text-[10px] break-all opacity-75" style={{ color: theme.textMuted }}>
                  {sanStatus.path}
                </div>
              )}
              <div className="text-[10px]" style={{ color: theme.textMuted }}>
                Engine: libghostty-vt (WASM) · {sanStatus?.os}/{sanStatus?.arch}
              </div>
              <div className="text-[10px]" style={{ color: theme.textMuted }}>
                Voice:{' '}
                {sanStatus?.voiceBackend
                  ? `Ready (${sanStatus.voiceBackend}) · /voice`
                  : 'Install ffmpeg or sox to enable /voice'}
              </div>

              <button
                type="button"
                disabled={updating}
                onClick={handleUpdateClick}
                className="w-full mt-1 py-2 px-3 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: theme.accent, color: theme.accentFg }}
              >
                {updating ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                {updating
                  ? 'Updating SAN…'
                  : sanStatus?.found
                    ? 'Check & Update SAN'
                    : 'Install SAN Automatically'}
              </button>

              {updateMsg && (
                <div
                  className="text-[11px] p-2 rounded-lg font-mono break-words"
                  style={{ backgroundColor: theme.chromeBg, color: theme.textMuted }}
                >
                  {updateMsg}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="space-y-0.5">
                <div className="text-[11px] font-medium">Default YOLO Mode</div>
                <div className="text-[10px]" style={{ color: theme.textMuted }}>
                  Start new SAN sessions in YOLO (bypass) mode
                </div>
              </div>
              <button
                type="button"
                onClick={() => onUpdateSettings({ defaultYolo: !settings.defaultYolo })}
                className="px-3 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors shrink-0"
                style={{
                  backgroundColor: settings.defaultYolo ? theme.accentSoft : theme.surfaceBg,
                  borderColor: settings.defaultYolo ? theme.accent : theme.border,
                  color: settings.defaultYolo ? theme.accent : theme.textMuted,
                }}
              >
                {settings.defaultYolo ? 'On' : 'Off'}
              </button>
            </div>

            <div className="pt-1">
              <button
                type="button"
                onClick={() => setAdvancedOpen((v) => !v)}
                className="flex items-center gap-1 text-[11px] cursor-pointer opacity-75 hover:opacity-100"
                style={{ color: theme.textMuted }}
              >
                {advancedOpen ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
                <span>Advanced</span>
              </button>
              {advancedOpen && (
                <div className="mt-2 space-y-1.5">
                  <label className="block text-[11px]" style={{ color: theme.textMuted }}>
                    Custom san binary path
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={customPath}
                      onChange={(e) => setCustomPath(e.target.value)}
                      placeholder="Auto-detect bundled / PATH"
                      className="flex-1 px-2.5 py-1.5 rounded-lg border text-xs font-mono outline-none"
                      style={{
                        backgroundColor: theme.surfaceBg,
                        borderColor: theme.border,
                        color: theme.text,
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ sanBinaryPath: customPath.trim() })}
                      className="px-3 py-1.5 rounded-lg border text-xs cursor-pointer hover:opacity-90"
                      style={{
                        backgroundColor: theme.surfaceBg,
                        borderColor: theme.border,
                        color: theme.text,
                      }}
                    >
                      Save
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          {appUpdate && (
            <div
              className="pt-3 border-t flex items-center justify-between text-[11px]"
              style={{ borderColor: theme.border, color: theme.textMuted }}
            >
              <span className="font-mono">
                SAN Desktop {appUpdate.currentVersion}
              </span>
              {appUpdate.updateAvailable ? (
                <button
                  type="button"
                  onClick={() => void api.openExternalURL(appUpdate.releaseURL)}
                  className="inline-flex items-center gap-1 font-medium cursor-pointer hover:underline"
                  style={{ color: theme.accent }}
                >
                  <span>Update {appUpdate.latestVersion}</span>
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              ) : (
                <span className="opacity-70">Up to date</span>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
