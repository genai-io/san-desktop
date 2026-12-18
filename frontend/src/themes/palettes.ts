import type { ITheme } from 'ghostty-web';

export interface AppTheme {
  id: string;
  name: string;
  kind: 'dark' | 'light';
  chromeBg: string;
  sidebarBg: string;
  surfaceBg: string;
  border: string;
  text: string;
  textMuted: string;
  accent: string;
  accentFg: string;
  accentSoft: string;
  terminal: ITheme;
}

export const THEMES: AppTheme[] = [
  {
    id: 'bright-white',
    name: 'Bright White',
    kind: 'light',
    chromeBg: '#ffffff',
    sidebarBg: '#f8fafc',
    surfaceBg: '#f1f5f9',
    border: 'rgba(15, 23, 42, 0.09)',
    text: '#111827',
    textMuted: '#64748b',
    accent: '#305c9f',
    accentFg: '#ffffff',
    accentSoft: 'rgba(48, 92, 159, 0.10)',
    terminal: {
      background: '#ffffff',
      foreground: '#1f2937',
      cursor: '#305c9f',
      cursorAccent: '#ffffff',
      selectionBackground: 'rgba(48, 92, 159, 0.18)',
      black: '#1f2937',
      red: '#b91c1c',
      green: '#15803d',
      yellow: '#9a6700',
      blue: '#305c9f',
      magenta: '#6d54b8',
      cyan: '#0e7490',
      white: '#64748b',
      brightBlack: '#475569',
      brightRed: '#dc2626',
      brightGreen: '#16a34a',
      brightYellow: '#b45309',
      brightBlue: '#2563eb',
      brightMagenta: '#7c3aed',
      brightCyan: '#0891b2',
      brightWhite: '#111827',
    },
  },
  {
    id: 'paper-light',
    name: 'Warm Paper',
    kind: 'light',
    chromeBg: '#f7f5f0',
    sidebarBg: '#f3f0ea',
    surfaceBg: '#eae6de',
    border: 'rgba(30, 34, 45, 0.10)',
    text: '#1f232c',
    textMuted: '#656d7e',
    accent: '#2f6feb',
    accentFg: '#ffffff',
    accentSoft: 'rgba(47, 111, 235, 0.12)',
    terminal: {
      background: '#faf8f5',
      foreground: '#24292f',
      cursor: '#2f6feb',
      cursorAccent: '#faf8f5',
      selectionBackground: 'rgba(47, 111, 235, 0.2)',
      black: '#24292f',
      red: '#cf222e',
      green: '#1a7f37',
      yellow: '#9a6700',
      blue: '#0969da',
      magenta: '#8250df',
      cyan: '#1b7c83',
      white: '#6e7781',
      brightBlack: '#57606a',
      brightRed: '#a40e26',
      brightGreen: '#2da44e',
      brightYellow: '#bf8700',
      brightBlue: '#218bff',
      brightMagenta: '#a475f9',
      brightCyan: '#3192aa',
      brightWhite: '#111827',
    },
  },
  {
    id: 'obsidian',
    name: 'Obsidian',
    kind: 'dark',
    chromeBg: '#0c0e13',
    sidebarBg: '#10131a',
    surfaceBg: '#161a24',
    border: 'rgba(255, 255, 255, 0.08)',
    text: '#e6eaf2',
    textMuted: '#8892a6',
    accent: '#80a8f1',
    accentFg: '#0c0e13',
    accentSoft: 'rgba(128, 168, 241, 0.14)',
    terminal: {
      background: '#0d0f14',
      foreground: '#e4e8f0',
      cursor: '#80a8f1',
      cursorAccent: '#0d0f14',
      selectionBackground: 'rgba(128, 168, 241, 0.28)',
      black: '#1a1f2b',
      red: '#f7768e',
      green: '#73daca',
      yellow: '#e0af68',
      blue: '#7aa2f7',
      magenta: '#bb9af7',
      cyan: '#7dcfff',
      white: '#c0caf5',
      brightBlack: '#565f89',
      brightRed: '#ff899d',
      brightGreen: '#9ece6a',
      brightYellow: '#f0c674',
      brightBlue: '#8db4ff',
      brightMagenta: '#d2b4ff',
      brightCyan: '#9ae2ff',
      brightWhite: '#f1f5ff',
    },
  },
  {
    id: 'ghostty-dark',
    name: 'Ghostty Dark',
    kind: 'dark',
    chromeBg: '#14171f',
    sidebarBg: '#181c26',
    surfaceBg: '#202634',
    border: 'rgba(255, 255, 255, 0.09)',
    text: '#e8ecf4',
    textMuted: '#8c96ad',
    accent: '#64d2ff',
    accentFg: '#0c0e13',
    accentSoft: 'rgba(100, 210, 255, 0.14)',
    terminal: {
      background: '#161922',
      foreground: '#e6eaf3',
      cursor: '#64d2ff',
      cursorAccent: '#161922',
      selectionBackground: 'rgba(100, 210, 255, 0.25)',
      black: '#232836',
      red: '#ff6b7a',
      green: '#5ce0a8',
      yellow: '#f6c177',
      blue: '#6cb6ff',
      magenta: '#c792ea',
      cyan: '#64d2ff',
      white: '#d4dce8',
      brightBlack: '#64708a',
      brightRed: '#ff8896',
      brightGreen: '#7ff0bf',
      brightYellow: '#ffd796',
      brightBlue: '#8cc9ff',
      brightMagenta: '#dcaff7',
      brightCyan: '#8be0ff',
      brightWhite: '#ffffff',
    },
  },
  {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    kind: 'dark',
    chromeBg: '#161722',
    sidebarBg: '#191b28',
    surfaceBg: '#222538',
    border: 'rgba(169, 177, 214, 0.12)',
    text: '#c0caf5',
    textMuted: '#787c99',
    accent: '#7aa2f7',
    accentFg: '#161722',
    accentSoft: 'rgba(122, 162, 247, 0.16)',
    terminal: {
      background: '#1a1b26',
      foreground: '#c0caf5',
      cursor: '#c0caf5',
      cursorAccent: '#1a1b26',
      selectionBackground: 'rgba(122, 162, 247, 0.28)',
      black: '#15161e',
      red: '#f7768e',
      green: '#9ece6a',
      yellow: '#e0af68',
      blue: '#7aa2f7',
      magenta: '#bb9af7',
      cyan: '#7dcfff',
      white: '#a9b1d6',
      brightBlack: '#414868',
      brightRed: '#f7768e',
      brightGreen: '#9ece6a',
      brightYellow: '#e0af68',
      brightBlue: '#7aa2f7',
      brightMagenta: '#bb9af7',
      brightCyan: '#7dcfff',
      brightWhite: '#c0caf5',
    },
  },
  {
    id: 'catppuccin-mocha',
    name: 'Catppuccin',
    kind: 'dark',
    chromeBg: '#181825',
    sidebarBg: '#1b1b2a',
    surfaceBg: '#252538',
    border: 'rgba(205, 214, 244, 0.1)',
    text: '#cdd6f4',
    textMuted: '#9399b2',
    accent: '#cba6f7',
    accentFg: '#181825',
    accentSoft: 'rgba(203, 166, 247, 0.16)',
    terminal: {
      background: '#1e1e2e',
      foreground: '#cdd6f4',
      cursor: '#f5e0dc',
      cursorAccent: '#1e1e2e',
      selectionBackground: 'rgba(203, 166, 247, 0.28)',
      black: '#45475a',
      red: '#f38ba8',
      green: '#a6e3a1',
      yellow: '#f9e2af',
      blue: '#89b4fa',
      magenta: '#f5c2e7',
      cyan: '#94e2d5',
      white: '#bac2de',
      brightBlack: '#585b70',
      brightRed: '#f38ba8',
      brightGreen: '#a6e3a1',
      brightYellow: '#f9e2af',
      brightBlue: '#89b4fa',
      brightMagenta: '#f5c2e7',
      brightCyan: '#94e2d5',
      brightWhite: '#a6adc8',
    },
  },
];

const SYMBOL_FALLBACKS =
  '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans CJK SC", "Apple Symbols", "Segoe UI Symbol", "Noto Sans Symbols 2", "Apple Color Emoji", "Segoe UI Emoji", monospace';

export const FONT_PRESETS = [
  {
    label: 'SF Mono / JetBrains',
    value: `"SF Mono", "JetBrains Mono", Menlo, "Cascadia Code", Consolas, ${SYMBOL_FALLBACKS}`,
  },
  {
    label: 'JetBrains Mono',
    value: `"JetBrains Mono", "SF Mono", Menlo, Consolas, ${SYMBOL_FALLBACKS}`,
  },
  {
    label: 'Menlo / Consolas',
    value: `Menlo, Monaco, Consolas, ${SYMBOL_FALLBACKS}`,
  },
  {
    label: 'Cascadia Code',
    value: `"Cascadia Code", "Cascadia Mono", Consolas, ${SYMBOL_FALLBACKS}`,
  },
  {
    label: 'Maple Mono',
    value: `"Maple Mono", "SF Mono", "JetBrains Mono", ${SYMBOL_FALLBACKS}`,
  },
  {
    label: 'Fira Code',
    value: `"Fira Code", "SF Mono", Menlo, ${SYMBOL_FALLBACKS}`,
  },
];

export const AUTO_THEME_ID = 'auto';

export function getThemeById(id: string): AppTheme {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

export function resolveTheme(id: string, systemDark: boolean): AppTheme {
  if (id === AUTO_THEME_ID) {
    return getThemeById(systemDark ? 'obsidian' : 'bright-white');
  }
  return getThemeById(id);
}
