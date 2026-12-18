import { useEffect, useRef, useState } from 'react';
import { FitAddon, Terminal, init as initGhostty } from 'ghostty-web';
import { ArrowDown, Image as ImageIcon, RotateCcw, X, ZoomIn } from 'lucide-react';
import { api, type SessionInfo, type Settings } from '../lib/api';
import {
  renderBoxOrBlockCell,
  type BoxCell,
  type GhosttyRendererLike,
} from '../lib/boxDrawing';
import type { AppTheme } from '../themes/palettes';

const KITTY_PLACEHOLDER = 0x10eeee;

const SAN_LIGHT_LOGO_PREFIX = 'iVBORw0KGgoAAAANSUhEUgAAAMAAAACoCAYAAAC2e+EwAAAh';
const SAN_DARK_LOGO_PREFIX = 'iVBORw0KGgoAAAANSUhEUgAAAMAAAACoCAYAAAC2e+EwAAAj';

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

  const colors = dark ? ['#80A8F1', '#B49BF2', '#E68484'] : ['#305C9F', '#6D54B8', '#B84A52'];
  const paths = [
    'M 256.00 82.00 L 303.52 164.31 L 175.04 386.84 L 80.00 386.84 Z',
    'M 320.24 193.27 L 367.76 275.57 L 303.52 386.84 L 208.48 386.84 Z',
    'M 384.48 304.53 L 432.00 386.84 L 336.96 386.84 Z',
  ];
  paths.forEach((d, i) => {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    p.setAttribute('fill', colors[i]);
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
  sanLogo?: 'light' | 'dark';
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
  onActivity,
  onAttention,
}: GhosttyPaneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const overlayLayerRef = useRef<HTMLDivElement | null>(null);
  const overlayNodesRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const imeInputRef = useRef<HTMLTextAreaElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const kittyImagesRef = useRef<Map<number, StoredKittyImage>>(new Map());
  const composingRef = useRef(false);
  const lastCompositionRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const lastImePosRef = useRef<{ x: number; y: number; h: number; fs: number }>({
    x: -1,
    y: -1,
    h: -1,
    fs: -1,
  });
  const wheelAccumRef = useRef<{ dy: number; lastAt: number }>({ dy: 0, lastAt: 0 });
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const fontSizeRef = useRef(settings.fontSize);
  fontSizeRef.current = settings.fontSize;

  const [exitedCode, setExitedCode] = useState<number | null>(
    session.status === 'exited' ? session.exitCode : null,
  );
  const [connectionState, setConnectionState] = useState<'connecting' | 'open' | 'closed'>('connecting');
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [scrolledUp, setScrolledUp] = useState(false);
  const scrolledUpRef = useRef(false);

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
    if (suspendedRef.current) return;
    syncImePosition();
    const ta = imeInputRef.current;
    if (ta) {
      ta.focus({ preventScroll: true });
    }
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

  const drawKittyOverlay = () => {
    if (!activeRef.current) return;
    syncImePosition();
    const term = termRef.current;
    const layer = overlayLayerRef.current;
    if (!term || !layer || !term.wasmTerm || !term.renderer) return;

    const images = kittyImagesRef.current;
    const nodes = overlayNodesRef.current;

    if (images.size === 0) {
      if (nodes.size > 0) {
        for (const el of nodes.values()) el.remove();
        nodes.clear();
      }
      return;
    }

    const termCanvas = term.renderer.getCanvas();
    const cssW = termCanvas.clientWidth || parseFloat(termCanvas.style.width) || 0;
    const cssH = termCanvas.clientHeight || parseFloat(termCanvas.style.height) || 0;
    if (cssW <= 0 || cssH <= 0) return;

    if (layer.style.width !== `${cssW}px`) layer.style.width = `${cssW}px`;
    if (layer.style.height !== `${cssH}px`) layer.style.height = `${cssH}px`;

    const cols = term.cols;
    const rows = term.rows;
    const charW = term.renderer.charWidth;
    const charH = term.renderer.charHeight;
    if (cols <= 0 || rows <= 0 || charW <= 0 || charH <= 0) return;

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

    if (viewportY <= 0) {
      const cells = term.wasmTerm.getViewport();
      for (let r = 0; r < rows; r++) {
        scanRow(r, cells, r * cols);
      }
    } else {
      const viewportCells = term.wasmTerm.getViewport();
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

    // Remove DOM nodes for images no longer visible on screen.
    for (const [id, el] of nodes.entries()) {
      if (!boxes.has(id) || !images.has(id)) {
        el.remove();
        nodes.delete(id);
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

      let wrapper = nodes.get(box.id);
      if (!wrapper) {
        wrapper = document.createElement('div');
        wrapper.style.position = 'absolute';
        wrapper.style.left = '0';
        wrapper.style.top = '0';
        wrapper.style.overflow = 'hidden';

        if (entry.sanLogo) {
          wrapper.style.pointerEvents = 'none';
          wrapper.appendChild(createSanLogoSVG(entry.sanLogo === 'dark'));
        } else {
          wrapper.style.pointerEvents = 'auto';
          wrapper.style.cursor = 'zoom-in';
          wrapper.style.borderRadius = '6px';
          wrapper.title = 'Click to view full-resolution image';
          const imgEl = document.createElement('img');
          imgEl.src = entry.src;
          imgEl.draggable = false;
          imgEl.style.width = '100%';
          imgEl.style.height = '100%';
          imgEl.style.objectFit = 'contain';
          imgEl.style.display = 'block';
          imgEl.style.position = 'absolute';
          imgEl.style.left = '0';
          wrapper.appendChild(imgEl);
          const previewSrc = entry.src;
          wrapper.addEventListener('click', (ev) => {
            ev.stopPropagation();
            setLightboxSrc(previewSrc);
          });
        }
        layer.appendChild(wrapper);
        nodes.set(box.id, wrapper);
      }

      wrapper.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      wrapper.style.width = `${w}px`;
      wrapper.style.height = `${h}px`;

      if (!entry.sanLogo) {
        const imgEl = wrapper.firstElementChild as HTMLImageElement | null;
        if (imgEl) {
          imgEl.style.height = `${fullH}px`;
          if (spanRows < fullRows && box.minRow === 0) {
            imgEl.style.top = `${h - fullH}px`;
          } else {
            imgEl.style.top = '0px';
          }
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
    let pendingChunks: Uint8Array[] = [];
    let pendingBytes = 0;
    let wsOpenedAt = 0;
    let lastActivityEmit = 0;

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
      scheduleOverlay();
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

      // Smooth 1:1 trackpad & wheel scrolling for fullscreen TUI apps with SGR mouse tracking.
      term.attachCustomWheelEventHandler((ev: WheelEvent) => {
        if (!term || !term.wasmTerm || !term.renderer) return false;
        const mouseTracked = term.hasMouseTracking();
        const altScreen = term.wasmTerm.isAlternateScreen();
        if (!mouseTracked && !altScreen) return false;

        let dy = ev.deltaY;
        if (ev.deltaMode === WheelEvent.DOM_DELTA_LINE) {
          dy *= 24;
        } else if (ev.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
          dy *= 24 * Math.max(1, term.rows);
        }
        if (dy === 0) return true;

        const now = performance.now();
        const acc = wheelAccumRef.current;
        if (now - acc.lastAt > 160 || Math.sign(dy) !== Math.sign(acc.dy)) {
          acc.dy = 0;
        }
        acc.lastAt = now;
        acc.dy += dy;

        const stepPx = 24;
        const steps = Math.trunc(acc.dy / stepPx);
        if (steps === 0) return true;
        acc.dy -= steps * stepPx;

        const count = Math.min(Math.abs(steps), 8);
        const down = steps > 0;

        if (mouseTracked) {
          const rect = term.renderer.getCanvas().getBoundingClientRect();
          const col = Math.max(
            1,
            Math.min(term.cols, Math.floor((ev.clientX - rect.left) / term.renderer.charWidth) + 1),
          );
          const row = Math.max(
            1,
            Math.min(term.rows, Math.floor((ev.clientY - rect.top) / term.renderer.charHeight) + 1),
          );
          const btn = down ? 65 : 64;
          const seq = `\x1b[<${btn};${col};${row}M`;
          sendTextInput(seq.repeat(count));
        } else {
          sendTextInput((down ? '\x1b[B' : '\x1b[A').repeat(count));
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

      // Suppress tofu-box drawing for U+10EEEE Kitty placeholders and draw
      // box-drawing / block-element glyphs (─ │ ╭ ╮ ╰ ╯ █ ░ ...) as seamless
      // pixel-aligned vector geometry so horizontal rules never split into dashes.
      const renderer = term.renderer as unknown as GhosttyRendererLike & {
        renderCellText?: (cell: BoxCell, col: number, row: number) => void;
      };
      if (renderer && typeof renderer.renderCellText === 'function') {
        const origRenderCellText = renderer.renderCellText.bind(renderer);
        renderer.renderCellText = (cell, col, row) => {
          if (cell.codepoint === KITTY_PLACEHOLDER) return;
          if (renderBoxOrBlockCell(renderer, cell, col, row)) return;
          origRenderCellText(cell, col, row);
        };
      }

      fitAddon.fit();
      fitAddon.observeResize();

      termRef.current = term;
      fitRef.current = fitAddon;

      const sendResize = (cols: number, rows: number) => {
        if (ws && ws.readyState === WebSocket.OPEN && cols > 0 && rows > 0) {
          ws.send(JSON.stringify({ type: 'resize', cols, rows }));
        }
      };

      // Forward any terminal-generated responses (e.g. DSR cursor queries) to PTY.
      term.onData((data) => sendTextInput(data));
      term.onResize(({ cols, rows }) => {
        sendResize(cols, rows);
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
        if (fitAddon && term) {
          fitAddon.fit();
          sendResize(term.cols, term.rows);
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
              const sanLogo =
                msg.data.length === 11568 && msg.data.startsWith(SAN_LIGHT_LOGO_PREFIX)
                  ? 'light'
                  : msg.data.length === 12028 && msg.data.startsWith(SAN_DARK_LOGO_PREFIX)
                    ? 'dark'
                    : undefined;
              const existingNode = overlayNodesRef.current.get(msg.id);
              if (existingNode) {
                existingNode.remove();
                overlayNodesRef.current.delete(msg.id);
              }
              kittyImagesRef.current.set(msg.id, {
                id: msg.id,
                cols: msg.cols ?? 0,
                rows: msg.rows ?? 0,
                src: `data:image/png;base64,${msg.data}`,
                sanLogo,
              });
              scheduleOverlay();
            } else if (msg.type === 'kitty_delete') {
              if (!msg.id) {
                kittyImagesRef.current.clear();
                for (const el of overlayNodesRef.current.values()) el.remove();
                overlayNodesRef.current.clear();
              } else {
                kittyImagesRef.current.delete(msg.id);
                const el = overlayNodesRef.current.get(msg.id);
                if (el) {
                  el.remove();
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
      pendingChunks = [];
      pendingBytes = 0;
      ws?.close();
      fitAddon?.dispose();
      term?.dispose();
      kittyImagesRef.current.clear();
      for (const el of overlayNodesRef.current.values()) el.remove();
      overlayNodesRef.current.clear();
      wsRef.current = null;
      fitRef.current = null;
      termRef.current = null;
    };
    // Re-create only when the session instance changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id]);

  // Live sync font & cursor style without restarting PTY
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    term.options.fontSize = settings.fontSize;
    term.options.fontFamily = settings.fontFamily;
    term.options.cursorStyle = settings.cursorStyle;
    requestAnimationFrame(() => {
      fitRef.current?.fit();
      drawKittyOverlay();
    });
  }, [settings.fontSize, settings.fontFamily, settings.cursorStyle]);

  // Refit & focus when tab becomes active or padding changes
  useEffect(() => {
    if (!active) return;
    const raf = requestAnimationFrame(() => {
      fitRef.current?.fit();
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
        if (ev.key.toLowerCase() === 'v') {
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
        requestAnimationFrame(() => focusTerminal());
      }}
      onClick={() => focusTerminal()}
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

      {lightboxSrc && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-8"
          onClick={(e) => {
            e.stopPropagation();
            setLightboxSrc(null);
            requestAnimationFrame(() => focusTerminal());
          }}
        >
          <div className="relative max-w-[90vw] max-h-[88vh] flex flex-col items-center gap-3">
            <img
              src={lightboxSrc}
              alt="Inline preview"
              className="max-w-full max-h-[82vh] rounded-xl shadow-2xl object-contain bg-white/5"
              onClick={(e) => e.stopPropagation()}
            />
            <div className="flex items-center gap-2 text-xs text-white/80">
              <ZoomIn className="w-3.5 h-3.5" />
              <span>Click anywhere outside to close</span>
            </div>
          </div>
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
