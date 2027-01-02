import { useEffect, useRef, useState } from 'react';
import { FitAddon, Terminal, init as initGhostty } from 'ghostty-web';
import {
  ArrowDown,
  ChevronDown,
  ChevronUp,
  Clipboard,
  Copy,
  Eraser,
  FolderOpen,
  Image as ImageIcon,
  ImagePlus,
  RotateCcw,
  Search,
  X,
  ZoomIn,
} from 'lucide-react';
import { api, type SessionInfo, type Settings } from '../lib/api';
import {
  createFastRenderer,
  type FastRendererController,
  type FastRendererLike,
} from '../lib/fastRender';
import type { AppTheme } from '../themes/palettes';

const KITTY_PLACEHOLDER = 0x10eeee;

const SAN_LOGO_SIGNATURES: Array<{ len: number; prefix: string; variant: 'light' | 'dark' }> = [
  // v1.27+ Warm Paper rounded-corner gradient logos
  { len: 18704, prefix: 'iVBORw0KGgoAAAANSUhEUgAAAMAAAACoCAYAAAC2e+EwAAA2kUlEQVR4', variant: 'light' },
  { len: 19248, prefix: 'iVBORw0KGgoAAAANSUhEUgAAAMAAAACoCAYAAAC2e+EwAAA4KklEQVR4', variant: 'dark' },
  // Legacy v1.26 flat logos
  { len: 11568, prefix: 'iVBORw0KGgoAAAANSUhEUgAAAMAAAACoCAYAAAC2e+EwAAAh', variant: 'light' },
  { len: 12028, prefix: 'iVBORw0KGgoAAAANSUhEUgAAAMAAAACoCAYAAAC2e+EwAAAj', variant: 'dark' },
];

function detectSanLogo(b64: string): 'light' | 'dark' | undefined {
  for (const sig of SAN_LOGO_SIGNATURES) {
    if (b64.length === sig.len && b64.startsWith(sig.prefix)) {
      return sig.variant;
    }
  }
  return undefined;
}

let sanLogoSvgSeq = 0;

let ghosttyInitPromise: Promise<void> | null = null;
function ensureGhosttyReady(): Promise<void> {
  if (!ghosttyInitPromise) {
    ghosttyInitPromise = initGhostty();
  }
  return ghosttyInitPromise;
}

function quoteShellPath(p: string): string {
  if (!/[\s"'\\$`!()&;|<>?*]/.test(p)) {
    return p;
  }
  return `'${p.replace(/'/g, `'\\''`)}'`;
}

function createSanLogoSVG(dark: boolean): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '68 70 376 330');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.style.width = '100%';
  svg.style.height = '100%';
  svg.style.display = 'block';
  svg.style.shapeRendering = 'geometricPrecision';

  const seq = ++sanLogoSvgSeq;
  const defs = document.createElementNS(ns, 'defs');
  const gradients = [
    {
      id: `san-kt-g1-${seq}`,
      x1: '80', y1: '387', x2: '265', y2: '82',
      c0: dark ? '#3B7BF6' : '#274E8A',
      c1: dark ? '#80B8FF' : '#3E73C4',
    },
    {
      id: `san-kt-g2-${seq}`,
      x1: '200', y1: '387', x2: '350', y2: '190',
      c0: dark ? '#7C56E8' : '#5B43A3',
      c1: dark ? '#C29BFF' : '#8468D4',
    },
    {
      id: `san-kt-g3-${seq}`,
      x1: '330', y1: '387', x2: '415', y2: '295',
      c0: dark ? '#E04F6D' : '#A33B44',
      c1: dark ? '#FF8C94' : '#D45E67',
    },
  ];
  for (const g of gradients) {
    const lg = document.createElementNS(ns, 'linearGradient');
    lg.setAttribute('id', g.id);
    lg.setAttribute('x1', g.x1);
    lg.setAttribute('y1', g.y1);
    lg.setAttribute('x2', g.x2);
    lg.setAttribute('y2', g.y2);
    lg.setAttribute('gradientUnits', 'userSpaceOnUse');
    const s0 = document.createElementNS(ns, 'stop');
    s0.setAttribute('offset', '0%');
    s0.setAttribute('stop-color', g.c0);
    const s1 = document.createElementNS(ns, 'stop');
    s1.setAttribute('offset', '100%');
    s1.setAttribute('stop-color', g.c1);
    lg.appendChild(s0);
    lg.appendChild(s1);
    defs.appendChild(lg);
  }
  svg.appendChild(defs);

  const paths = [
    'M 87.36 374.09 Q 80.00 386.84 94.72 386.84 L 168.72 386.84 Q 173.63 386.84 176.09 382.59 L 300.36 167.34 Q 302.82 163.09 300.36 158.84 L 263.36 94.75 Q 256.00 82.00 248.64 94.75 Z',
    'M 212.67 374.09 Q 205.31 386.84 220.03 386.84 L 294.04 386.84 Q 298.94 386.84 301.40 382.59 L 363.02 275.86 Q 365.47 271.61 363.02 267.36 L 326.02 203.27 Q 318.66 190.52 311.29 203.27 Z',
    'M 337.99 374.09 Q 330.62 386.84 345.35 386.84 L 417.28 386.84 Q 432.00 386.84 424.64 374.09 L 388.67 311.80 Q 381.31 299.05 373.95 311.80 Z',
  ];
  paths.forEach((d, i) => {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    p.setAttribute('fill', `url(#${gradients[i].id})`);
    svg.appendChild(p);
  });
  return svg;
}

function encodeSpecialKey(ev: KeyboardEvent, appCursorMode: boolean): string | null {
  const modBits =
    (ev.shiftKey ? 1 : 0) |
    (ev.altKey ? 2 : 0) |
    (ev.ctrlKey ? 4 : 0);
  const csiMod = modBits > 0 ? `;${modBits + 1}` : '';

  // Ctrl + letter / symbol
  if (ev.ctrlKey && !ev.metaKey && !ev.altKey) {
    const k = ev.key.toLowerCase();
    if (k.length === 1 && k >= 'a' && k <= 'z') {
      return String.fromCharCode(k.charCodeAt(0) - 96);
    }
    if (ev.key === ' ' || ev.key === '@') return '\x00';
    if (ev.key === '[') return '\x1b';
    if (ev.key === '\\') return '\x1c';
    if (ev.key === ']') return '\x1d';
    if (ev.key === '^') return '\x1e';
    if (ev.key === '_') return '\x1f';
  }

  switch (ev.key) {
    case 'Enter':
      if (ev.shiftKey) return '\x1b[13;2u';
      if (ev.altKey) return '\x1b\r';
      return '\r';
    case 'Backspace':
      if (ev.altKey) return '\x1b\x7f';
      if (ev.metaKey) return '\x15'; // Cmd+Backspace -> kill line (Ctrl+U)
      return '\x7f';
    case 'Tab':
      return ev.shiftKey ? '\x1b[Z' : '\t';
    case 'Escape':
      return '\x1b';
    case 'ArrowUp':
      if (csiMod) return `\x1b[1${csiMod}A`;
      return appCursorMode ? '\x1bOA' : '\x1b[A';
    case 'ArrowDown':
      if (csiMod) return `\x1b[1${csiMod}B`;
      return appCursorMode ? '\x1bOB' : '\x1b[B';
    case 'ArrowRight':
      if (ev.metaKey) return '\x05'; // Cmd+Right -> end of line (Ctrl+E)
      if (csiMod) return `\x1b[1${csiMod}C`;
      return appCursorMode ? '\x1bOC' : '\x1b[C';
    case 'ArrowLeft':
      if (ev.metaKey) return '\x01'; // Cmd+Left -> start of line (Ctrl+A)
      if (csiMod) return `\x1b[1${csiMod}D`;
      return appCursorMode ? '\x1bOD' : '\x1b[D';
    case 'Home':
      return csiMod ? `\x1b[1${csiMod}H` : '\x1b[H';
    case 'End':
      return csiMod ? `\x1b[1${csiMod}F` : '\x1b[F';
    case 'Delete':
      return csiMod ? `\x1b[3${csiMod}~` : '\x1b[3~';
    case 'Insert':
      return csiMod ? `\x1b[2${csiMod}~` : '\x1b[2~';
    case 'PageUp':
      return csiMod ? `\x1b[5${csiMod}~` : '\x1b[5~';
    case 'PageDown':
      return csiMod ? `\x1b[6${csiMod}~` : '\x1b[6~';
    case 'F1': return '\x1bOP';
    case 'F2': return '\x1bOQ';
    case 'F3': return '\x1bOR';
    case 'F4': return '\x1bOS';
    case 'F5': return '\x1b[15~';
    case 'F6': return '\x1b[17~';
    case 'F7': return '\x1b[18~';
    case 'F8': return '\x1b[19~';
    case 'F9': return '\x1b[20~';
    case 'F10': return '\x1b[21~';
    case 'F11': return '\x1b[23~';
    case 'F12': return '\x1b[24~';
    default:
      return null;
  }
}

interface StoredKittyImage {
  id: number;
  cols: number;
  rows: number;
  src: string;
  fullUrl: string;
  previewUrl?: string;
  sanLogo?: 'light' | 'dark';
}

interface OverlayNodeRecord {
  el: HTMLDivElement;
  imgEl: HTMLImageElement | null;
  x: number;
  y: number;
  w: number;
  h: number;
  innerY: number;
  fullH: number;
  visible: boolean;
}

function base64ToBlobUrl(b64: string, mime = 'image/png'): string {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

function revokeKittyImageUrls(entry: StoredKittyImage | undefined) {
  if (!entry) return;
  if (entry.fullUrl.startsWith('blob:')) URL.revokeObjectURL(entry.fullUrl);
  if (entry.previewUrl && entry.previewUrl.startsWith('blob:')) {
    URL.revokeObjectURL(entry.previewUrl);
  }
}

async function buildRetinaPreviewUrl(
  fullUrl: string,
  targetCssW: number,
  targetCssH: number,
): Promise<string | null> {
  try {
    const resp = await fetch(fullUrl);
    const blob = await resp.blob();
    const bmp = await createImageBitmap(blob);
    try {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const maxW = Math.min(1400, Math.max(640, Math.round(targetCssW * dpr)));
      const maxH = Math.min(1400, Math.max(480, Math.round(targetCssH * dpr)));
      if (bmp.width <= maxW && bmp.height <= maxH) {
        return null;
      }
      const scale = Math.min(maxW / bmp.width, maxH / bmp.height);
      const outW = Math.max(1, Math.round(bmp.width * scale));
      const outH = Math.max(1, Math.round(bmp.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, 0, 0, outW, outH);
      const outBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png'),
      );
      return outBlob ? URL.createObjectURL(outBlob) : null;
    } finally {
      bmp.close();
    }
  } catch {
    return null;
  }
}

interface GhosttyPaneProps {
  session: SessionInfo;
  active: boolean;
  suspended?: boolean;
  theme: AppTheme;
  settings: Settings;
  platform: string;
  onExit: (sessionId: string, code: number) => void;
  onRestart: (sessionId: string) => void;
  onClose: (sessionId: string) => void;
  onAttachImage?: () => void;
  onActivity?: (sessionId: string) => void;
  onAttention?: (sessionId: string, message?: string) => void;
}

export function GhosttyPane({
  session,
  active,
  suspended = false,
  theme,
  settings,
  platform,
  onExit,
  onRestart,
  onClose,
  onAttachImage,
  onActivity,
  onAttention,
}: GhosttyPaneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const overlayLayerRef = useRef<HTMLDivElement | null>(null);
  const overlayNodesRef = useRef<Map<number, OverlayNodeRecord>>(new Map());
  const overlayLayerSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const imeInputRef = useRef<HTMLTextAreaElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const fastRendererRef = useRef<FastRendererController | null>(null);
  const mountedThemeIdRef = useRef<string>('');
  const kittyImagesRef = useRef<Map<number, StoredKittyImage>>(new Map());
  const composingRef = useRef(false);
  const lastCompositionRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const lastImePosRef = useRef<{ x: number; y: number; h: number; fs: number }>({
    x: -1,
    y: -1,
    h: -1,
    fs: -1,
  });
  const wheelAccumRef = useRef<{
    dy: number;
    lastAt: number;
    rectLeft: number;
    rectTop: number;
    clientX: number;
    clientY: number;
    mouseTracked: boolean;
  }>({
    dy: 0,
    lastAt: 0,
    rectLeft: 0,
    rectTop: 0,
    clientX: 0,
    clientY: 0,
    mouseTracked: false,
  });
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const fontSizeRef = useRef(settings.fontSize);
  fontSizeRef.current = settings.fontSize;
  const prevFontSizeRef = useRef(settings.fontSize);
  const toastTimerRef = useRef<number | null>(null);

  const [exitedCode, setExitedCode] = useState<number | null>(
    session.status === 'exited' ? session.exitCode : null,
  );
  const [connectionState, setConnectionState] = useState<'connecting' | 'open' | 'closed'>('connecting');
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [lightboxZoom, setLightboxZoom] = useState(1);
  const [toast, setToast] = useState<string | null>(null);
  const [scrolledUp, setScrolledUp] = useState(false);
  const scrolledUpRef = useRef(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatches, setSearchMatches] = useState<
    Array<{ bufferRow: number; col: number; cols: number }>
  >([]);
  const [searchIndex, setSearchIndex] = useState(0);
  const [searchHighlight, setSearchHighlight] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    hasSelection: boolean;
  } | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchOpenRef = useRef(false);
  searchOpenRef.current = searchOpen;

  const activeRef = useRef(active);
  activeRef.current = active;
  const suspendedRef = useRef(suspended);
  suspendedRef.current = suspended;
  const onActivityRef = useRef(onActivity);
  onActivityRef.current = onActivity;
  const onAttentionRef = useRef(onAttention);
  onAttentionRef.current = onAttention;

  useEffect(() => {
    setExitedCode(session.status === 'exited' ? session.exitCode : null);
  }, [session.status, session.exitCode]);

  const showToast = (msg: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast(msg);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, 900);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const sendRawBytes = (bytes: Uint8Array) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(bytes);
    }
  };

  const sendTextInput = (text: string) => {
    if (!text) return;
    sendRawBytes(new TextEncoder().encode(text));
  };

  const sendBracketedPaste = (text: string) => {
    if (!text) return;
    const term = termRef.current;
    if (term?.wasmTerm?.hasBracketedPaste()) {
      sendTextInput(`\x1b[200~${text}\x1b[201~`);
    } else {
      sendTextInput(text);
    }
  };

  const syncImePosition = () => {
    if (composingRef.current) return;
    const term = termRef.current;
    const ta = imeInputRef.current;
    if (!term || !ta || !term.wasmTerm || !term.renderer) return;
    const cursor = term.wasmTerm.getCursor();
    const charW = term.renderer.charWidth;
    const charH = term.renderer.charHeight;
    if (charW <= 0 || charH <= 0) return;
    const x = Math.max(0, Math.round(cursor.x * charW));
    const y = Math.max(0, Math.round(cursor.y * charH));
    const h = Math.max(16, Math.round(charH));
    const fs = fontSizeRef.current;
    const prev = lastImePosRef.current;
    if (prev.x === x && prev.y === y && prev.h === h && prev.fs === fs) {
      return;
    }
    lastImePosRef.current = { x, y, h, fs };
    ta.style.left = `${x}px`;
    ta.style.top = `${y}px`;
    ta.style.height = `${h}px`;
    ta.style.lineHeight = `${h}px`;
    ta.style.fontSize = `${fs}px`;
  };

  const focusTerminal = () => {
    if (suspendedRef.current || searchOpenRef.current) return;
    syncImePosition();
    const ta = imeInputRef.current;
    if (ta) {
      ta.focus({ preventScroll: true });
    }
  };

  const clearTerminalView = () => {
    const term = termRef.current;
    if (term && term.wasmTerm && !term.wasmTerm.isAlternateScreen()) {
      term.clear();
    }
    sendTextInput('\x0c');
    focusTerminal();
  };

  const computeMatchHighlight = (match: { bufferRow: number; col: number; cols: number } | null) => {
    const term = termRef.current;
    if (!match || !term || !term.wasmTerm || !term.renderer) {
      setSearchHighlight(null);
      return;
    }
    const sbLen = term.wasmTerm.isAlternateScreen() ? 0 : term.getScrollbackLength();
    const vpY = term.wasmTerm.isAlternateScreen() ? 0 : Math.round(term.getViewportY());
    const topRow = sbLen - vpY;
    const screenRow = match.bufferRow - topRow;
    if (screenRow < 0 || screenRow >= term.rows) {
      setSearchHighlight(null);
      return;
    }
    setSearchHighlight({
      x: Math.round(match.col * term.renderer.charWidth),
      y: Math.round(screenRow * term.renderer.charHeight),
      w: Math.max(4, Math.round(match.cols * term.renderer.charWidth)),
      h: Math.round(term.renderer.charHeight),
    });
  };

  const jumpToSearchMatch = (
    list: Array<{ bufferRow: number; col: number; cols: number }>,
    idx: number,
  ) => {
    const term = termRef.current;
    if (!term || !term.wasmTerm || list.length === 0) {
      setSearchHighlight(null);
      return;
    }
    const safeIdx = ((idx % list.length) + list.length) % list.length;
    setSearchIndex(safeIdx);
    const match = list[safeIdx];
    if (!term.wasmTerm.isAlternateScreen()) {
      const sbLen = term.getScrollbackLength();
      const targetVpY = Math.max(0, Math.min(sbLen, sbLen - match.bufferRow + Math.floor(term.rows / 2)));
      term.scrollToLine(targetVpY);
    }
    requestAnimationFrame(() => computeMatchHighlight(match));
  };

  const runTerminalSearch = (query: string) => {
    const term = termRef.current;
    const needle = query.trim().toLowerCase();
    if (!term || !term.wasmTerm || !needle) {
      setSearchMatches([]);
      setSearchIndex(0);
      setSearchHighlight(null);
      return;
    }

    const cols = term.cols;
    const rows = term.rows;
    const isAlt = term.wasmTerm.isAlternateScreen();
    const sbLen = isAlt ? 0 : term.getScrollbackLength();
    const found: Array<{ bufferRow: number; col: number; cols: number }> = [];

    const scanCells = (
      bufferRow: number,
      cells: ReturnType<typeof term.wasmTerm.getViewport> | null,
      offset: number,
    ) => {
      if (!cells) return;
      let text = '';
      const colStart: number[] = [];
      const colSpan: number[] = [];
      for (let c = 0; c < cols; c++) {
        const cell = cells[offset + c];
        if (!cell || cell.width === 0) continue;
        const cp = cell.codepoint;
        const ch = !cp || cp === KITTY_PLACEHOLDER ? ' ' : String.fromCodePoint(cp);
        const w = cell.width || 1;
        for (let k = 0; k < ch.length; k++) {
          colStart.push(c);
          colSpan.push(w);
        }
        text += ch;
      }
      const lower = text.toLowerCase();
      let from = 0;
      while (from < lower.length) {
        const pos = lower.indexOf(needle, from);
        if (pos === -1) break;
        const startCol = colStart[pos] ?? 0;
        const endIdx = Math.min(colStart.length - 1, pos + needle.length - 1);
        const endCol = (colStart[endIdx] ?? startCol) + (colSpan[endIdx] ?? 1);
        found.push({ bufferRow, col: startCol, cols: Math.max(1, endCol - startCol) });
        from = pos + Math.max(1, needle.length);
      }
    };

    for (let r = 0; r < sbLen; r++) {
      scanCells(r, term.getScrollbackLine(r), 0);
    }
    const vpCells = term.wasmTerm.getViewport();
    for (let r = 0; r < rows; r++) {
      scanCells(sbLen + r, vpCells, r * cols);
    }

    setSearchMatches(found);
    if (found.length > 0) {
      jumpToSearchMatch(found, found.length - 1);
    } else {
      setSearchIndex(0);
      setSearchHighlight(null);
    }
  };

  const openSearch = () => {
    setCtxMenu(null);
    setSearchOpen(true);
    requestAnimationFrame(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    });
  };

  const closeSearch = () => {
    setSearchOpen(false);
    setSearchMatches([]);
    setSearchHighlight(null);
    searchOpenRef.current = false;
    requestAnimationFrame(() => focusTerminal());
  };

  const handleClipboardEvent = (clipboardData: DataTransfer | null) => {
    const items = Array.from(clipboardData?.items ?? []);
    const hasImage = items.some((it) => it.type.startsWith('image/'));
    const text = clipboardData?.getData('text/plain') ?? '';
    if (text && !hasImage) {
      sendBracketedPaste(text);
      return;
    }
    if (hasImage) {
      sendRawBytes(new Uint8Array([0x16]));
      return;
    }
    if (text) {
      sendBracketedPaste(text);
      return;
    }
    // Empty text in clipboardData (e.g. native macOS image pasteboard) -> let san read OS clipboard
    sendRawBytes(new Uint8Array([0x16]));
  };

  const drawKittyOverlay = (
    preFetchedViewport?: ReturnType<NonNullable<Terminal['wasmTerm']>['getViewport']> | null,
  ) => {
    if (!activeRef.current) return;
    syncImePosition();
    const term = termRef.current;
    const layer = overlayLayerRef.current;
    if (!term || !layer || !term.wasmTerm || !term.renderer) return;

    const images = kittyImagesRef.current;
    const nodes = overlayNodesRef.current;

    if (images.size === 0) {
      if (nodes.size > 0) {
        for (const rec of nodes.values()) rec.el.remove();
        nodes.clear();
      }
      return;
    }

    const cols = term.cols;
    const rows = term.rows;
    const charW = term.renderer.charWidth;
    const charH = term.renderer.charHeight;
    if (cols <= 0 || rows <= 0 || charW <= 0 || charH <= 0) return;

    const cssW = Math.round(cols * charW);
    const cssH = Math.round(rows * charH);
    const prevLayer = overlayLayerSizeRef.current;
    if (prevLayer.w !== cssW || prevLayer.h !== cssH) {
      prevLayer.w = cssW;
      prevLayer.h = cssH;
      layer.style.width = `${cssW}px`;
      layer.style.height = `${cssH}px`;
    }

    const viewportY = Math.round(term.getViewportY());
    const sbLen = term.getScrollbackLength();

    type Box = {
      id: number;
      minCol: number;
      maxCol: number;
      minRow: number;
      maxRow: number;
    };
    const boxes = new Map<number, Box>();

    const scanRow = (r: number, cells: ReturnType<typeof term.wasmTerm.getViewport> | null, offset: number) => {
      if (!cells) return;
      for (let c = 0; c < cols; c++) {
        const cell = cells[offset + c];
        if (!cell || cell.codepoint !== KITTY_PLACEHOLDER) continue;
        const id = ((cell.fg_r & 0xff) << 16) | ((cell.fg_g & 0xff) << 8) | (cell.fg_b & 0xff);
        if (id === 0) continue;
        const existing = boxes.get(id);
        if (!existing) {
          boxes.set(id, { id, minCol: c, maxCol: c, minRow: r, maxRow: r });
        } else {
          if (c < existing.minCol) existing.minCol = c;
          if (c > existing.maxCol) existing.maxCol = c;
          if (r < existing.minRow) existing.minRow = r;
          if (r > existing.maxRow) existing.maxRow = r;
        }
      }
    };

    const viewportCells = preFetchedViewport ?? term.wasmTerm.getViewport();
    if (viewportY <= 0) {
      for (let r = 0; r < rows; r++) {
        scanRow(r, viewportCells, r * cols);
      }
    } else {
      for (let r = 0; r < rows; r++) {
        if (r < viewportY) {
          const sbOffset = sbLen - viewportY + r;
          if (sbOffset >= 0 && sbOffset < sbLen) {
            scanRow(r, term.getScrollbackLine(sbOffset), 0);
          }
        } else {
          const screenRow = r - viewportY;
          if (screenRow >= 0 && screenRow < rows) {
            scanRow(r, viewportCells, screenRow * cols);
          }
        }
      }
    }

    // Keep off-screen DOM nodes mounted (hidden) so WebKit keeps decoded GPU textures hot;
    // only destroy nodes whose image ID was explicitly deleted.
    for (const [id, rec] of nodes.entries()) {
      if (!images.has(id)) {
        rec.el.remove();
        nodes.delete(id);
      } else if (!boxes.has(id) && rec.visible) {
        rec.visible = false;
        rec.el.style.visibility = 'hidden';
        rec.el.style.pointerEvents = 'none';
      }
    }

    for (const box of boxes.values()) {
      const entry = images.get(box.id);
      if (!entry) continue;

      const x = Math.round(box.minCol * charW);
      const y = Math.round(box.minRow * charH);
      const spanCols = box.maxCol - box.minCol + 1;
      const spanRows = box.maxRow - box.minRow + 1;
      const w = Math.round(spanCols * charW);
      const h = Math.round(spanRows * charH);
      const fullRows = entry.rows > 0 ? entry.rows : spanRows;
      const fullH = Math.round(fullRows * charH);
      const innerY = spanRows < fullRows && box.minRow === 0 ? h - fullH : 0;

      let rec = nodes.get(box.id);
      if (!rec) {
        const wrapper = document.createElement('div');
        wrapper.style.position = 'absolute';
        wrapper.style.left = '0';
        wrapper.style.top = '0';
        wrapper.style.overflow = 'hidden';
        wrapper.style.willChange = 'transform';
        wrapper.style.contain = 'layout paint style';

        let imgEl: HTMLImageElement | null = null;
        if (entry.sanLogo) {
          wrapper.style.pointerEvents = 'none';
          wrapper.appendChild(createSanLogoSVG(entry.sanLogo === 'dark'));
        } else {
          wrapper.style.pointerEvents = 'auto';
          wrapper.style.cursor = 'zoom-in';
          wrapper.style.borderRadius = '6px';
          wrapper.title = 'Click to view full-resolution image';
          imgEl = document.createElement('img');
          imgEl.src = entry.src;
          imgEl.decoding = 'async';
          imgEl.draggable = false;
          imgEl.style.width = '100%';
          imgEl.style.height = `${fullH}px`;
          imgEl.style.objectFit = 'contain';
          imgEl.style.display = 'block';
          imgEl.style.position = 'absolute';
          imgEl.style.left = '0';
          imgEl.style.top = '0';
          imgEl.style.willChange = 'transform';
          wrapper.appendChild(imgEl);
          const imageId = box.id;
          wrapper.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const cur = kittyImagesRef.current.get(imageId);
            if (cur) setLightboxSrc(cur.fullUrl);
          });
        }
        layer.appendChild(wrapper);
        rec = {
          el: wrapper,
          imgEl,
          x: -1,
          y: -1,
          w: -1,
          h: -1,
          innerY: Number.NaN,
          fullH: fullH,
          visible: true,
        };
        nodes.set(box.id, rec);
      }

      if (!rec.visible) {
        rec.visible = true;
        rec.el.style.visibility = 'visible';
        if (!entry.sanLogo) {
          rec.el.style.pointerEvents = 'auto';
        }
      }
      if (rec.x !== x || rec.y !== y) {
        rec.x = x;
        rec.y = y;
        rec.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      }
      if (rec.w !== w) {
        rec.w = w;
        rec.el.style.width = `${w}px`;
      }
      if (rec.h !== h) {
        rec.h = h;
        rec.el.style.height = `${h}px`;
      }

      if (rec.imgEl) {
        if (rec.fullH !== fullH) {
          rec.fullH = fullH;
          rec.imgEl.style.height = `${fullH}px`;
        }
        if (rec.innerY !== innerY) {
          rec.innerY = innerY;
          rec.imgEl.style.transform = `translate3d(0, ${innerY}px, 0)`;
        }
      }
    }
  };

  useEffect(() => {
    let disposed = false;
    let term: Terminal | null = null;
    let fitAddon: FitAddon | null = null;
    let ws: WebSocket | null = null;
    let overlayRaf = 0;
    let writeRaf = 0;
    let wheelRaf = 0;
    let resizeTimer: number | null = null;
    let lastSentCols = 0;
    let lastSentRows = 0;
    let pendingChunks: Uint8Array[] = [];
    let pendingBytes = 0;
    let wsOpenedAt = 0;
    let lastActivityEmit = 0;
    let detachOverlayWheel: (() => void) | null = null;

    const syncScrollIndicator = () => {
      const isUp =
        !!term &&
        !!term.wasmTerm &&
        !term.wasmTerm.isAlternateScreen() &&
        term.getViewportY() > 2;
      if (scrolledUpRef.current !== isUp) {
        scrolledUpRef.current = isUp;
        setScrolledUp(isUp);
      }
    };

    const scheduleOverlay = () => {
      if (overlayRaf || !activeRef.current) return;
      overlayRaf = requestAnimationFrame(() => {
        overlayRaf = 0;
        if (!disposed && activeRef.current) drawKittyOverlay();
      });
    };

    const flushWrites = () => {
      writeRaf = 0;
      if (disposed || !term || pendingChunks.length === 0) {
        pendingChunks = [];
        pendingBytes = 0;
        return;
      }
      let batch: Uint8Array;
      if (pendingChunks.length === 1) {
        batch = pendingChunks[0];
      } else {
        batch = new Uint8Array(pendingBytes);
        let offset = 0;
        for (const c of pendingChunks) {
          batch.set(c, offset);
          offset += c.length;
        }
      }
      pendingChunks = [];
      pendingBytes = 0;
      term.write(batch);
      syncScrollIndicator();
    };

    const enqueueWrite = (chunk: Uint8Array) => {
      pendingChunks.push(chunk);
      pendingBytes += chunk.length;
      if (!writeRaf) {
        writeRaf = requestAnimationFrame(flushWrites);
      }
    };

    const mount = async () => {
      await ensureGhosttyReady();
      if (typeof document !== 'undefined' && document.fonts) {
        await Promise.race([
          Promise.all([
            document.fonts.load(`400 ${settings.fontSize}px "JetBrains Mono"`),
            document.fonts.load(`700 ${settings.fontSize}px "JetBrains Mono"`),
            document.fonts.load(`italic 400 ${settings.fontSize}px "JetBrains Mono"`),
          ]),
          new Promise((resolve) => setTimeout(resolve, 250)),
        ]).catch(() => {});
      }
      if (disposed || !containerRef.current) return;

      term = new Terminal({
        fontSize: settings.fontSize,
        fontFamily: settings.fontFamily,
        cursorStyle: settings.cursorStyle,
        // Disable ghostty-web's 120fps idle row-repaint loop when cursorBlink is on
        cursorBlink: false,
        scrollback: 10000,
        // Let macOS trackpad native momentum drive scrolling without double-smoothing lag
        smoothScrollDuration: 0,
        theme: theme.terminal,
      });

      fitAddon = new FitAddon();
      term.loadAddon(fitAddon);
      term.open(containerRef.current);

      // Only run expensive link hover WASM/regex scanning while Cmd/Ctrl is held,
      // and route Cmd/Ctrl+Click links through the backend system browser opener.
      const termAny = term as unknown as {
        processMouseMove?: (ev: MouseEvent) => void;
        handleMouseLeave?: () => void;
        handleClick?: (ev: MouseEvent) => void;
        handleWheel?: (ev: WheelEvent) => void;
        currentHoveredLink?: unknown;
        linkDetector?: { getLinkAt: (col: number, row: number) => Promise<{ text?: string } | undefined> };
      };
      if (typeof termAny.processMouseMove === 'function') {
        const origProcessMouseMove = termAny.processMouseMove.bind(term);
        termAny.processMouseMove = (ev: MouseEvent) => {
          if (!ev.metaKey && !ev.ctrlKey) {
            if (termAny.currentHoveredLink) {
              termAny.handleMouseLeave?.();
            }
            return;
          }
          origProcessMouseMove(ev);
        };
      }
      if (typeof termAny.handleClick === 'function') {
        containerRef.current.removeEventListener('click', termAny.handleClick);
      }
      const customHandleClick = async (ev: MouseEvent) => {
        if (!ev.metaKey && !ev.ctrlKey) return;
        if (!term || !term.renderer || !term.wasmTerm || !termAny.linkDetector) return;
        const rect = term.renderer.getCanvas().getBoundingClientRect();
        const col = Math.floor((ev.clientX - rect.left) / term.renderer.charWidth);
        const row = Math.floor((ev.clientY - rect.top) / term.renderer.charHeight);
        const sbLen = term.wasmTerm.getScrollbackLength();
        const vpY = Math.max(0, Math.floor(term.getViewportY()));
        const bufferRow =
          vpY > 0 ? (row < vpY ? sbLen - vpY + row : sbLen + (row - vpY)) : sbLen + row;
        const link = await termAny.linkDetector.getLinkAt(col, bufferRow);
        if (link?.text && /^(https?:\/\/|mailto:)/i.test(link.text)) {
          ev.preventDefault();
          ev.stopPropagation();
          void api.openExternalURL(link.text);
        }
      };
      termAny.handleClick = customHandleClick;
      containerRef.current.addEventListener('click', customHandleClick);

      // Forward wheel events that hit interactive Kitty image overlays back to ghostty-web
      // so scrolling never stalls when the cursor passes over an inline image.
      const overlayEl = overlayLayerRef.current;
      if (overlayEl && typeof termAny.handleWheel === 'function') {
        const forwardOverlayWheel = (ev: WheelEvent) => {
          termAny.handleWheel?.(ev);
        };
        overlayEl.addEventListener('wheel', forwardOverlayWheel, { passive: false });
        detachOverlayWheel = () => overlayEl.removeEventListener('wheel', forwardOverlayWheel);
      }

      const flushWheel = () => {
        wheelRaf = 0;
        if (disposed || !term || !term.wasmTerm || !term.renderer) return;
        const acc = wheelAccumRef.current;
        const stepPx = Math.max(14, Math.round(term.renderer.charHeight || 19));
        const rawSteps = Math.trunc(acc.dy / stepPx);
        if (rawSteps === 0) return;
        acc.dy -= rawSteps * stepPx;

        const mag = Math.abs(rawSteps);
        const count = mag >= 3 ? Math.min(12, Math.round(mag * 1.35)) : mag;
        const down = rawSteps > 0;

        if (acc.mouseTracked) {
          const col = Math.max(
            1,
            Math.min(
              term.cols,
              Math.floor((acc.clientX - acc.rectLeft) / term.renderer.charWidth) + 1,
            ),
          );
          const row = Math.max(
            1,
            Math.min(
              term.rows,
              Math.floor((acc.clientY - acc.rectTop) / term.renderer.charHeight) + 1,
            ),
          );
          const btn = down ? 65 : 64;
          sendTextInput(`\x1b[<${btn};${col};${row}M`.repeat(count));
        } else {
          sendTextInput((down ? '\x1b[B' : '\x1b[A').repeat(count));
        }
      };

      term.attachCustomWheelEventHandler((ev: WheelEvent) => {
        if (!term || !term.wasmTerm || !term.renderer) return false;
        const mouseTracked = term.hasMouseTracking();
        const altScreen = term.wasmTerm.isAlternateScreen();
        if (!mouseTracked && !altScreen) return false;

        const linePx = Math.max(14, Math.round(term.renderer.charHeight || 19));
        let dy = ev.deltaY;
        if (ev.deltaMode === WheelEvent.DOM_DELTA_LINE) {
          dy *= linePx;
        } else if (ev.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
          dy *= linePx * Math.max(1, term.rows);
        }
        if (dy === 0) return true;

        const now = performance.now();
        const acc = wheelAccumRef.current;
        if (now - acc.lastAt > 160 || Math.sign(dy) !== Math.sign(acc.dy)) {
          acc.dy = 0;
          const rect = term.renderer.getCanvas().getBoundingClientRect();
          acc.rectLeft = rect.left;
          acc.rectTop = rect.top;
        }
        acc.lastAt = now;
        acc.dy += dy;
        acc.clientX = ev.clientX;
        acc.clientY = ev.clientY;
        acc.mouseTracked = mouseTracked;

        if (!wheelRaf) {
          wheelRaf = requestAnimationFrame(flushWheel);
        }
        return true;
      });

      // Disable ghostty-web's contenteditable div & internal textarea so
      // our dedicated sibling IME textarea owns 100% of keyboard & IME input
      // cleanly without WebKit top-left caret bugs or beforeinput interference.
      containerRef.current.removeAttribute('contenteditable');
      containerRef.current.setAttribute('tabindex', '-1');
      containerRef.current.addEventListener('focus', () => {
        focusTerminal();
      });
      if (term.textarea) {
        term.textarea.disabled = true;
        term.textarea.tabIndex = -1;
      }
      term.focus = () => focusTerminal();

      const renderer = term.renderer as unknown as FastRendererLike;

      type ViewportCells = ReturnType<NonNullable<Terminal['wasmTerm']>['getViewport']>;
      type ViewportCell = ViewportCells[number];
      const wasmTermAny = term.wasmTerm;
      if (
        renderer &&
        typeof renderer.render === 'function' &&
        wasmTermAny &&
        typeof wasmTermAny.getLine === 'function'
      ) {
        const origRender = renderer.render.bind(renderer);
        const origGetLine = wasmTermAny.getLine.bind(wasmTermAny);
        let inFrame = false;
        let frameViewport: ViewportCells | null = null;
        let frameCols = 0;
        let frameRows = 0;
        let rowViews: ViewportCell[][] = [];

        wasmTermAny.getLine = (row: number) => {
          if (!inFrame) {
            return origGetLine(row);
          }
          if (row < 0 || row >= frameRows) return null;
          if (!frameViewport) {
            wasmTermAny.update();
            frameViewport = wasmTermAny.getViewport();
          }
          let view = rowViews[row];
          if (!view || view.length !== frameCols) {
            view = new Array<ViewportCell>(frameCols);
            rowViews[row] = view;
          }
          const base = row * frameCols;
          for (let c = 0; c < frameCols; c++) {
            view[c] = frameViewport[base + c];
          }
          return view;
        };

        renderer.render = (buffer, forceAll, viewportY, termObj, scrollbarOpacity) => {
          if (!activeRef.current) return;
          if (buffer === wasmTermAny) {
            const dims = wasmTermAny.getDimensions();
            frameCols = dims.cols;
            frameRows = dims.rows;
            frameViewport = null;
            inFrame = true;
            try {
              origRender(buffer, forceAll, viewportY, termObj, scrollbarOpacity);
            } finally {
              inFrame = false;
              const captured = frameViewport;
              frameViewport = null;
              if (captured && kittyImagesRef.current.size > 0 && activeRef.current) {
                drawKittyOverlay(captured);
              }
            }
          } else {
            origRender(buffer, forceAll, viewportY, termObj, scrollbarOpacity);
          }
        };
      }

      if (renderer && typeof renderer.renderLine === 'function') {
        const fast = createFastRenderer(
          renderer,
          themeRef.current.terminal,
          themeRef.current.kind === 'light',
        );
        fastRendererRef.current = fast;
        mountedThemeIdRef.current = themeRef.current.id;
        renderer.renderLine = fast.renderLine;
      }

      fitAddon.fit();
      fitAddon.observeResize();

      termRef.current = term;
      fitRef.current = fitAddon;

      const sendResizeNow = (cols: number, rows: number) => {
        if (ws && ws.readyState === WebSocket.OPEN && cols > 0 && rows > 0) {
          if (cols === lastSentCols && rows === lastSentRows) return;
          lastSentCols = cols;
          lastSentRows = rows;
          ws.send(JSON.stringify({ type: 'resize', cols, rows }));
        }
      };

      const scheduleResize = (cols: number, rows: number) => {
        if (resizeTimer !== null) {
          window.clearTimeout(resizeTimer);
        }
        resizeTimer = window.setTimeout(() => {
          resizeTimer = null;
          if (!disposed) sendResizeNow(cols, rows);
        }, 60);
      };

      term.onData((data) => sendTextInput(data));
      term.onResize(({ cols, rows }) => {
        scheduleResize(cols, rows);
        scheduleOverlay();
      });
      term.onScroll(() => {
        syncScrollIndicator();
        scheduleOverlay();
      });
      term.onCursorMove(() => syncImePosition());

      ws = new WebSocket(api.sessionWebSocketURL(session.id));
      ws.binaryType = 'arraybuffer';
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) return;
        wsOpenedAt = performance.now();
        setConnectionState('open');
        if (resizeTimer !== null) {
          window.clearTimeout(resizeTimer);
          resizeTimer = null;
        }
        lastSentCols = 0;
        lastSentRows = 0;
        if (fitAddon && term) {
          fitAddon.fit();
          sendResizeNow(term.cols, term.rows);
        }
        if (activeRef.current) {
          focusTerminal();
          setTimeout(() => {
            if (!disposed && activeRef.current) focusTerminal();
          }, 80);
          setTimeout(() => {
            if (!disposed && activeRef.current) focusTerminal();
          }, 250);
        }
      };

      ws.onmessage = (ev) => {
        if (disposed || !term) return;
        if (ev.data instanceof ArrayBuffer) {
          enqueueWrite(new Uint8Array(ev.data));
          const now = performance.now();
          if (now - wsOpenedAt > 600 && now - lastActivityEmit >= 400) {
            lastActivityEmit = now;
            onActivityRef.current?.(session.id);
          }
          return;
        }
        if (typeof ev.data === 'string') {
          try {
            const msg = JSON.parse(ev.data) as {
              type: string;
              code?: number;
              id?: number;
              cols?: number;
              rows?: number;
              data?: string;
              message?: string;
            };
            if (msg.type === 'exit') {
              const code = msg.code ?? 0;
              setExitedCode(code);
              onExit(session.id, code);
            } else if (msg.type === 'attention') {
              onAttentionRef.current?.(session.id, msg.message);
            } else if (msg.type === 'kitty_image' && msg.id && msg.data) {
              const sanLogo = detectSanLogo(msg.data);
              const prevEntry = kittyImagesRef.current.get(msg.id);
              if (prevEntry) {
                revokeKittyImageUrls(prevEntry);
              }
              const existingNode = overlayNodesRef.current.get(msg.id);
              if (existingNode) {
                existingNode.el.remove();
                overlayNodesRef.current.delete(msg.id);
              }
              const fullUrl = sanLogo ? '' : base64ToBlobUrl(msg.data, 'image/png');
              const entry: StoredKittyImage = {
                id: msg.id,
                cols: msg.cols ?? 0,
                rows: msg.rows ?? 0,
                src: fullUrl,
                fullUrl,
                sanLogo,
              };
              kittyImagesRef.current.set(msg.id, entry);
              scheduleOverlay();

              if (!sanLogo && fullUrl) {
                const imgId = msg.id;
                const estW = Math.max(320, (msg.cols ?? 48) * (term.renderer?.charWidth || 9));
                const estH = Math.max(240, (msg.rows ?? 20) * (term.renderer?.charHeight || 19));
                void buildRetinaPreviewUrl(fullUrl, estW, estH).then((previewUrl) => {
                  if (!previewUrl) return;
                  const cur = kittyImagesRef.current.get(imgId);
                  if (disposed || cur !== entry) {
                    URL.revokeObjectURL(previewUrl);
                    return;
                  }
                  cur.previewUrl = previewUrl;
                  cur.src = previewUrl;
                  const rec = overlayNodesRef.current.get(imgId);
                  if (rec?.imgEl) {
                    rec.imgEl.src = previewUrl;
                  }
                });
              }
            } else if (msg.type === 'kitty_delete') {
              if (!msg.id) {
                for (const entry of kittyImagesRef.current.values()) {
                  revokeKittyImageUrls(entry);
                }
                kittyImagesRef.current.clear();
                for (const rec of overlayNodesRef.current.values()) rec.el.remove();
                overlayNodesRef.current.clear();
              } else {
                revokeKittyImageUrls(kittyImagesRef.current.get(msg.id));
                kittyImagesRef.current.delete(msg.id);
                const rec = overlayNodesRef.current.get(msg.id);
                if (rec) {
                  rec.el.remove();
                  overlayNodesRef.current.delete(msg.id);
                }
              }
              scheduleOverlay();
            }
          } catch {
            term.write(ev.data);
          }
        }
      };

      ws.onclose = () => {
        if (!disposed) {
          setConnectionState('closed');
        }
      };
    };

    void mount();

    return () => {
      disposed = true;
      if (overlayRaf) cancelAnimationFrame(overlayRaf);
      if (writeRaf) cancelAnimationFrame(writeRaf);
      if (wheelRaf) cancelAnimationFrame(wheelRaf);
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      detachOverlayWheel?.();
      pendingChunks = [];
      pendingBytes = 0;
      ws?.close();
      fitAddon?.dispose();
      term?.dispose();
      for (const entry of kittyImagesRef.current.values()) {
        revokeKittyImageUrls(entry);
      }
      kittyImagesRef.current.clear();
      for (const rec of overlayNodesRef.current.values()) rec.el.remove();
      overlayNodesRef.current.clear();
      fastRendererRef.current = null;
      mountedThemeIdRef.current = '';
      wsRef.current = null;
      fitRef.current = null;
      termRef.current = null;
    };
    // Re-create only when the session instance changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id]);

  useEffect(() => {
    const term = termRef.current;
    const fast = fastRendererRef.current;
    if (!term || !fast || mountedThemeIdRef.current === theme.id) return;
    mountedThemeIdRef.current = theme.id;
    const isLight = theme.kind === 'light';
    fast.applyTheme(theme.terminal, isLight);
    const isDark = !isLight;
    for (const [id, entry] of kittyImagesRef.current.entries()) {
      if (!entry.sanLogo) continue;
      const nextLogo = isDark ? 'dark' : 'light';
      if (entry.sanLogo === nextLogo) continue;
      entry.sanLogo = nextLogo;
      const rec = overlayNodesRef.current.get(id);
      if (rec) {
        rec.el.replaceChildren(createSanLogoSVG(isDark));
      }
    }
    if (activeRef.current && term.wasmTerm && term.renderer) {
      (term.renderer as unknown as FastRendererLike).render?.(
        term.wasmTerm,
        true,
        term.getViewportY(),
        term,
        0,
      );
    }
  }, [theme]);

  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    term.options.fontSize = settings.fontSize;
    term.options.fontFamily = settings.fontFamily;
    term.options.cursorStyle = settings.cursorStyle;
    if (prevFontSizeRef.current !== settings.fontSize) {
      prevFontSizeRef.current = settings.fontSize;
      if (activeRef.current) showToast(`${settings.fontSize}px`);
    }
    requestAnimationFrame(() => {
      fitRef.current?.fit();
      drawKittyOverlay();
    });
  }, [settings.fontSize, settings.fontFamily, settings.cursorStyle]);

  useEffect(() => {
    if (!active) return;
    const raf = requestAnimationFrame(() => {
      fitRef.current?.fit();
      const term = termRef.current;
      if (term?.wasmTerm && term.renderer) {
        (term.renderer as unknown as FastRendererLike).render?.(
          term.wasmTerm,
          true,
          term.getViewportY(),
          term,
          0,
        );
      }
      drawKittyOverlay();
      focusTerminal();
    });
    const t = setTimeout(() => {
      if (activeRef.current) focusTerminal();
    }, 60);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
    };
  }, [active, settings.padding, settings.sidebarOpen]);

  // Keep terminal focused when OS window gains focus or user finishes settings
  useEffect(() => {
    const onWindowFocus = () => {
      if (!activeRef.current) return;
      focusTerminal();
      const term = termRef.current;
      if (term?.hasFocusEvents() && wsRef.current?.readyState === WebSocket.OPEN) {
        sendTextInput('\x1b[I');
      }
    };
    const onWindowBlur = () => {
      const term = termRef.current;
      if (term?.hasFocusEvents() && wsRef.current?.readyState === WebSocket.OPEN) {
        sendTextInput('\x1b[O');
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && activeRef.current) {
        focusTerminal();
      }
    };
    const onForceFocus = () => {
      if (activeRef.current) focusTerminal();
    };
    const onGlobalKeyRescue = (ev: KeyboardEvent) => {
      if (!activeRef.current) return;
      const mod = platform === 'darwin' ? ev.metaKey : ev.ctrlKey;
      const lower = ev.key.toLowerCase();
      if ((platform === 'darwin' && mod && lower === 'f') || (platform !== 'darwin' && mod && ev.shiftKey && lower === 'f')) {
        ev.preventDefault();
        openSearch();
        return;
      }
      if ((platform === 'darwin' && mod && lower === 'k') || (platform !== 'darwin' && mod && ev.shiftKey && lower === 'k')) {
        ev.preventDefault();
        clearTerminalView();
        return;
      }
      const activeEl = document.activeElement;
      if (activeEl === imeInputRef.current) return;
      if (
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'SELECT')
      ) {
        return;
      }
      // If user starts typing while focus is on <body> or a toolbar button,
      // immediately redirect focus into the terminal textarea so no input is lost.
      if (ev.metaKey && !ev.ctrlKey) {
        if (lower === 'v') {
          // Focus textarea without preventDefault so native paste (and voice-tool ⌘V) fires cleanly.
          focusTerminal();
        }
        return;
      }
      focusTerminal();
      if (!ev.isComposing && ev.keyCode !== 229) {
        const appCursor = termRef.current?.getMode(1, false) ?? false;
        const special = encodeSpecialKey(ev, appCursor);
        if (special !== null) {
          ev.preventDefault();
          sendTextInput(special);
        } else if (!ev.ctrlKey && !ev.altKey && ev.key.length === 1) {
          ev.preventDefault();
          sendTextInput(ev.key);
        }
      }
    };
    const onWindowPaste = (ev: ClipboardEvent) => {
      if (!activeRef.current || suspendedRef.current) return;
      const activeEl = document.activeElement;
      if (
        activeEl &&
        activeEl !== imeInputRef.current &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'SELECT')
      ) {
        return;
      }
      ev.preventDefault();
      focusTerminal();
      handleClipboardEvent(ev.clipboardData);
    };
    window.addEventListener('focus', onWindowFocus);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('san:focus-terminal', onForceFocus);
    window.addEventListener('keydown', onGlobalKeyRescue, true);
    window.addEventListener('paste', onWindowPaste);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onWindowFocus);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('san:focus-terminal', onForceFocus);
      window.removeEventListener('keydown', onGlobalKeyRescue, true);
      window.removeEventListener('paste', onWindowPaste);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Re-run search whenever query changes while search bar is open
  useEffect(() => {
    if (!searchOpen) return;
    runTerminalSearch(searchQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchOpen, searchQuery]);

  useEffect(() => {
    setLightboxZoom(1);
    if (!lightboxSrc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setLightboxSrc(null);
        requestAnimationFrame(() => focusTerminal());
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lightboxSrc]);

  // Dismiss terminal context menu on outside click or Escape
  useEffect(() => {
    if (!ctxMenu) return;
    const dismiss = () => setCtxMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCtxMenu(null);
        requestAnimationFrame(() => focusTerminal());
      }
    };
    window.addEventListener('click', dismiss);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', dismiss);
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctxMenu]);

  // Listen for native Wails OS file drops & toolbar image insert events
  useEffect(() => {
    const onDropFiles = (ev: Event) => {
      if (!activeRef.current) return;
      const paths = (ev as CustomEvent<string[]>).detail;
      if (!Array.isArray(paths) || paths.length === 0) return;
      sendTextInput(paths.map(quoteShellPath).join(' ') + ' ');
      focusTerminal();
    };
    const onInsertRaw = (ev: Event) => {
      if (!activeRef.current) return;
      const detail = (ev as CustomEvent<{ text?: string; ctrlV?: boolean }>).detail;
      if (detail?.ctrlV) {
        sendRawBytes(new Uint8Array([0x16]));
      } else if (detail?.text) {
        sendTextInput(detail.text);
      }
      focusTerminal();
    };
    window.addEventListener('san:files-dropped', onDropFiles);
    window.addEventListener('san:insert-input', onInsertRaw);
    return () => {
      window.removeEventListener('san:files-dropped', onDropFiles);
      window.removeEventListener('san:insert-input', onInsertRaw);
    };
  }, []);

  const isMac = platform === 'darwin';

  return (
    <div
      data-file-drop-target
      className="relative flex-1 w-full h-full overflow-hidden"
      style={{
        display: active ? 'flex' : 'none',
        flexDirection: 'column',
        backgroundColor: theme.terminal.background,
      }}
      onMouseUp={() => {
        // Re-focus our dedicated IME textarea right after click/selection ends
        // (SelectionManager calls parentElement.focus() on mousedown).
        if (!searchOpenRef.current) {
          requestAnimationFrame(() => focusTerminal());
        }
      }}
      onClick={() => {
        if (ctxMenu) setCtxMenu(null);
        focusTerminal();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        const menuW = 196;
        const menuH = 220;
        const x = Math.min(e.clientX, window.innerWidth - menuW - 8);
        const y = Math.min(e.clientY, window.innerHeight - menuH - 8);
        setCtxMenu({
          x: Math.max(8, x),
          y: Math.max(8, y),
          hasSelection: Boolean(termRef.current?.hasSelection()),
        });
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFiles(true);
      }}
      onDragLeave={() => setIsDraggingFiles(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFiles(false);
        const files = Array.from(e.dataTransfer?.files ?? []);
        if (files.length > 0) {
          const names = files
            .map((f) => (f as File & { path?: string }).path || f.name)
            .map(quoteShellPath)
            .join(' ');
          if (names) {
            sendTextInput(names + ' ');
            focusTerminal();
          }
        }
      }}
    >
      <div
        className="flex-1 w-full h-full overflow-hidden"
        style={{ padding: `${settings.padding}px` }}
      >
        <div className="relative w-full h-full">
          <div ref={containerRef} className="ghostty-host w-full h-full" />
          {searchHighlight && (
            <div
              className="pointer-events-none absolute rounded-xs"
              style={{
                left: `${searchHighlight.x}px`,
                top: `${searchHighlight.y}px`,
                width: `${searchHighlight.w}px`,
                height: `${searchHighlight.h}px`,
                backgroundColor: theme.accent,
                opacity: 0.28,
                boxShadow: `0 0 0 1px ${theme.accent}`,
              }}
            />
          )}
          <div
            ref={overlayLayerRef}
            className="pointer-events-none absolute top-0 left-0 overflow-hidden"
          />
          <textarea
            ref={imeInputRef}
            aria-label="San terminal input"
            autoCorrect="off"
            autoCapitalize="off"
            autoComplete="off"
            spellCheck={false}
            rows={1}
            className="san-ime-input"
            onBlur={() => {
              composingRef.current = false;
            }}
            onKeyDown={(e) => {
              const ev = e.nativeEvent;
              if (ev.key === 'Escape' && !ev.isComposing && ev.keyCode !== 229) {
                composingRef.current = false;
              }
              if (composingRef.current || ev.isComposing || ev.keyCode === 229) {
                return;
              }

              const mod = isMac ? ev.metaKey : ev.ctrlKey;
              const lower = ev.key.toLowerCase();

              if (mod) {
                // App-level shortcuts bubble to window handler in App.tsx
                if (
                  ['t', 'w', 'b', ',', '=', '+', '-', '0'].includes(lower) ||
                  (ev.shiftKey && lower === 'd') ||
                  (lower >= '1' && lower <= '9')
                ) {
                  return;
                }
                if (lower === 'c' && termRef.current?.hasSelection()) {
                  e.preventDefault();
                  const sel = termRef.current.getSelection();
                  if (sel) {
                    void navigator.clipboard?.writeText(sel);
                    termRef.current.clearSelection();
                    showToast('Copied');
                  }
                  return;
                }
                if (lower === 'v') {
                  // Do NOT preventDefault here: let native WebKit paste fire so
                  // e.clipboardData works reliably for both ⌘V and voice-input tools.
                  return;
                }
                if (lower === 'a' && isMac) {
                  e.preventDefault();
                  sendTextInput('\x01');
                  return;
                }
                if ((isMac && lower === 'f') || (!isMac && ev.shiftKey && lower === 'f')) {
                  e.preventDefault();
                  openSearch();
                  return;
                }
                if ((isMac && lower === 'k') || (!isMac && ev.shiftKey && lower === 'k')) {
                  e.preventDefault();
                  clearTerminalView();
                  return;
                }
              }

              const appCursor = termRef.current?.getMode(1, false) ?? false;
              const special = encodeSpecialKey(ev, appCursor);
              if (special !== null) {
                e.preventDefault();
                sendTextInput(special);
              }
            }}
            onCompositionStart={() => {
              composingRef.current = true;
            }}
            onCompositionEnd={(e) => {
              composingRef.current = false;
              const ta = e.currentTarget;
              const text = e.data || ta.value;
              if (text) {
                lastCompositionRef.current = { text, at: performance.now() };
                sendTextInput(text);
              }
              // Defer clearing textarea.value by a tick so macOS WKWebView's
              // NSTextInputClient finishes its composition transaction cleanly
              // without corrupting subsequent IME compositions.
              setTimeout(() => {
                if (!composingRef.current) {
                  ta.value = '';
                  syncImePosition();
                }
              }, 0);
            }}
            onInput={(e) => {
              const native = e.nativeEvent as InputEvent;
              if (composingRef.current || native.isComposing || native.inputType === 'insertCompositionText') {
                return;
              }
              const ta = e.currentTarget;
              const val =
                (native.inputType === 'insertText' ||
                  native.inputType === 'insertReplacementText' ||
                  native.inputType === 'insertFromDictation') &&
                native.data
                  ? native.data
                  : ta.value;
              if (!val) return;
              const last = lastCompositionRef.current;
              if (
                (native.inputType === 'insertFromComposition' || val === last.text) &&
                performance.now() - last.at < 120
              ) {
                ta.value = '';
                return;
              }
              sendTextInput(val);
              ta.value = '';
            }}
            onPaste={(e) => {
              e.preventDefault();
              e.stopPropagation();
              handleClipboardEvent(e.clipboardData);
            }}
          />
        </div>
      </div>

      {searchOpen && (
        <div
          onClick={(e) => e.stopPropagation()}
          onMouseUp={(e) => e.stopPropagation()}
          className="absolute top-3 right-4 z-30 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border shadow-lg text-xs"
          style={{
            backgroundColor: theme.chromeBg,
            borderColor: theme.border,
            color: theme.text,
          }}
        >
          <Search className="w-3.5 h-3.5 shrink-0" style={{ color: theme.textMuted }} />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape') {
                e.preventDefault();
                closeSearch();
              } else if (e.key === 'Enter' && searchMatches.length > 0) {
                e.preventDefault();
                jumpToSearchMatch(searchMatches, searchIndex + (e.shiftKey ? -1 : 1));
              }
            }}
            placeholder="Find in terminal…"
            className="w-40 bg-transparent outline-none text-xs"
            style={{ color: theme.text }}
          />
          <span className="font-mono text-[10px] min-w-[36px] text-right" style={{ color: theme.textMuted }}>
            {searchQuery.trim()
              ? searchMatches.length > 0
                ? `${searchIndex + 1}/${searchMatches.length}`
                : '0/0'
              : ''}
          </span>
          <button
            type="button"
            disabled={searchMatches.length === 0}
            onClick={() => jumpToSearchMatch(searchMatches, searchIndex - 1)}
            className="p-1 rounded-md cursor-pointer disabled:opacity-30 hover:opacity-80"
            title="Previous match (Shift+Enter)"
          >
            <ChevronUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={searchMatches.length === 0}
            onClick={() => jumpToSearchMatch(searchMatches, searchIndex + 1)}
            className="p-1 rounded-md cursor-pointer disabled:opacity-30 hover:opacity-80"
            title="Next match (Enter)"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={closeSearch}
            className="p-1 rounded-md cursor-pointer opacity-70 hover:opacity-100"
            title="Close (Esc)"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {ctxMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          onMouseUp={(e) => e.stopPropagation()}
          className="fixed z-50 w-48 py-1 rounded-xl border shadow-xl text-xs"
          style={{
            top: `${ctxMenu.y}px`,
            left: `${ctxMenu.x}px`,
            backgroundColor: theme.chromeBg,
            borderColor: theme.border,
            color: theme.text,
          }}
        >
          {ctxMenu.hasSelection && (
            <button
              type="button"
              onClick={() => {
                const sel = termRef.current?.getSelection();
                if (sel) {
                  void navigator.clipboard?.writeText(sel);
                  termRef.current?.clearSelection();
                  showToast('Copied');
                }
                setCtxMenu(null);
                focusTerminal();
              }}
              className={`w-full flex items-center justify-between px-3 py-1.5 text-left cursor-pointer ${
                theme.kind === 'dark' ? 'hover:bg-white/8' : 'hover:bg-black/5'
              }`}
            >
              <span className="flex items-center gap-2">
                <Copy className="w-3.5 h-3.5" style={{ color: theme.textMuted }} />
                Copy
              </span>
              <span className="font-mono text-[10px]" style={{ color: theme.textMuted }}>
                {isMac ? '⌘C' : 'Ctrl+C'}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={async () => {
              setCtxMenu(null);
              try {
                const text = await navigator.clipboard?.readText();
                if (text) {
                  sendBracketedPaste(text);
                } else {
                  sendRawBytes(new Uint8Array([0x16]));
                }
              } catch {
                sendRawBytes(new Uint8Array([0x16]));
              }
              focusTerminal();
            }}
            className={`w-full flex items-center justify-between px-3 py-1.5 text-left cursor-pointer ${
              theme.kind === 'dark' ? 'hover:bg-white/8' : 'hover:bg-black/5'
            }`}
          >
            <span className="flex items-center gap-2">
              <Clipboard className="w-3.5 h-3.5" style={{ color: theme.textMuted }} />
              Paste
            </span>
            <span className="font-mono text-[10px]" style={{ color: theme.textMuted }}>
              {isMac ? '⌘V' : 'Ctrl+V'}
            </span>
          </button>
          <button
            type="button"
            onClick={openSearch}
            className={`w-full flex items-center justify-between px-3 py-1.5 text-left cursor-pointer ${
              theme.kind === 'dark' ? 'hover:bg-white/8' : 'hover:bg-black/5'
            }`}
          >
            <span className="flex items-center gap-2">
              <Search className="w-3.5 h-3.5" style={{ color: theme.textMuted }} />
              Find…
            </span>
            <span className="font-mono text-[10px]" style={{ color: theme.textMuted }}>
              {isMac ? '⌘F' : 'Ctrl+⇧F'}
            </span>
          </button>
          {onAttachImage && (
            <button
              type="button"
              onClick={() => {
                setCtxMenu(null);
                onAttachImage();
              }}
              className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer ${
                theme.kind === 'dark' ? 'hover:bg-white/8' : 'hover:bg-black/5'
              }`}
            >
              <ImagePlus className="w-3.5 h-3.5" style={{ color: theme.textMuted }} />
              Attach Image…
            </button>
          )}
          <div className="my-1 border-t" style={{ borderColor: theme.border }} />
          <button
            type="button"
            onClick={() => {
              setCtxMenu(null);
              clearTerminalView();
            }}
            className={`w-full flex items-center justify-between px-3 py-1.5 text-left cursor-pointer ${
              theme.kind === 'dark' ? 'hover:bg-white/8' : 'hover:bg-black/5'
            }`}
          >
            <span className="flex items-center gap-2">
              <Eraser className="w-3.5 h-3.5" style={{ color: theme.textMuted }} />
              Clear
            </span>
            <span className="font-mono text-[10px]" style={{ color: theme.textMuted }}>
              {isMac ? '⌘K' : 'Ctrl+⇧K'}
            </span>
          </button>
          {session.workDir && (
            <button
              type="button"
              onClick={() => {
                setCtxMenu(null);
                void api.openPath(session.workDir);
                focusTerminal();
              }}
              className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer ${
                theme.kind === 'dark' ? 'hover:bg-white/8' : 'hover:bg-black/5'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" style={{ color: theme.textMuted }} />
              {isMac ? 'Reveal in Finder' : platform === 'windows' ? 'Open in Explorer' : 'Open Folder'}
            </button>
          )}
        </div>
      )}

      {lightboxSrc && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-8"
          onWheel={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const step = e.deltaY < 0 ? 0.15 : -0.15;
            setLightboxZoom((z) => Math.min(3, Math.max(1, Math.round((z + step) * 100) / 100)));
          }}
          onClick={(e) => {
            e.stopPropagation();
            setLightboxSrc(null);
            requestAnimationFrame(() => focusTerminal());
          }}
        >
          <div className="relative max-w-[90vw] max-h-[88vh] flex flex-col items-center gap-3">
            <div className="overflow-hidden rounded-xl shadow-2xl">
              <img
                src={lightboxSrc}
                alt="Inline preview"
                className="max-w-[88vw] max-h-[80vh] object-contain bg-white/5 transition-transform duration-100 ease-out"
                style={{ transform: `scale(${lightboxZoom})` }}
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxZoom((z) => (z > 1 ? 1 : 1.75));
                }}
              />
            </div>
            <div
              className="flex items-center gap-3 text-xs text-white/80"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={async () => {
                  try {
                    const resp = await fetch(lightboxSrc);
                    const blob = await resp.blob();
                    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
                      await navigator.clipboard.write([
                        new ClipboardItem({ [blob.type || 'image/png']: blob }),
                      ]);
                      showToast('Copied image');
                    }
                  } catch {
                    showToast('Copy failed');
                  }
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/12 hover:bg-white/20 text-white cursor-pointer transition-colors"
              >
                <Copy className="w-3 h-3" />
                Copy image
              </button>
              <span className="inline-flex items-center gap-1 text-white/70">
                <ZoomIn className="w-3.5 h-3.5" />
                {lightboxZoom > 1 ? `${lightboxZoom.toFixed(2).replace(/\.?0+$/, '')}×` : 'Scroll to zoom'}
              </span>
              <span className="text-white/55">Esc to close</span>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          className="pointer-events-none absolute right-4 z-40 px-2.5 py-1 rounded-lg border shadow-md text-[11px] font-medium backdrop-blur-md"
          style={{
            bottom: scrolledUp && exitedCode === null ? '54px' : '16px',
            backgroundColor: theme.chromeBg,
            borderColor: theme.border,
            color: theme.text,
          }}
        >
          {toast}
        </div>
      )}

      {isDraggingFiles && (
        <div
          className="pointer-events-none absolute inset-3 rounded-xl border-2 border-dashed flex items-center justify-center gap-2 backdrop-blur-xs"
          style={{
            borderColor: theme.accent,
            backgroundColor: theme.accentSoft,
            color: theme.text,
          }}
        >
          <ImageIcon className="w-4 h-4" style={{ color: theme.accent }} />
          <span className="text-sm font-medium">Drop images or files into San</span>
        </div>
      )}

      {scrolledUp && exitedCode === null && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            termRef.current?.scrollToBottom();
            scrolledUpRef.current = false;
            setScrolledUp(false);
            focusTerminal();
          }}
          className="absolute bottom-4 right-4 z-20 w-8 h-8 rounded-full border shadow-md flex items-center justify-center cursor-pointer transition-opacity hover:opacity-100 opacity-85"
          style={{
            backgroundColor: theme.chromeBg,
            borderColor: theme.border,
            color: theme.text,
          }}
          title="Jump to bottom"
        >
          <ArrowDown className="w-3.5 h-3.5" />
        </button>
      )}

      {exitedCode !== null && (
        <div
          className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-3 px-4 py-2 rounded-full shadow-xl border backdrop-blur-md text-xs"
          style={{
            backgroundColor: theme.surfaceBg,
            borderColor: theme.border,
            color: theme.text,
          }}
        >
          <span style={{ color: theme.textMuted }}>
            Session exited ({exitedCode})
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRestart(session.id);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-medium cursor-pointer transition-opacity hover:opacity-90"
            style={{ backgroundColor: theme.accent, color: theme.accentFg }}
          >
            <RotateCcw className="w-3 h-3" />
            Restart
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose(session.id);
            }}
            className="p-1 rounded-full cursor-pointer opacity-70 hover:opacity-100"
            title="Close session"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {connectionState === 'connecting' && exitedCode === null && (
        <div
          className="pointer-events-none absolute top-3 right-4 text-[11px] px-2 py-0.5 rounded-full"
          style={{ backgroundColor: theme.surfaceBg, color: theme.textMuted }}
        >
          Connecting to Ghostty VT…
        </div>
      )}
    </div>
  );
}
