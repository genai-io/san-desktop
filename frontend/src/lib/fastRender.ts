import type { ITheme } from 'ghostty-web';
import { renderBoxOrBlockCell, type BoxCell, type GhosttyRendererLike } from './boxDrawing';

const FLAG_BOLD = 1;
const FLAG_ITALIC = 2;
const FLAG_UNDERLINE = 4;
const FLAG_STRIKETHROUGH = 8;
const FLAG_INVERSE = 16;
const FLAG_INVISIBLE = 32;
const FLAG_FAINT = 128;
const KITTY_PLACEHOLDER = 0x10eeee;

const ASCII_CHARS: string[] = Array.from({ length: 128 }, (_, i) => String.fromCharCode(i));

const ANSI_KEYS = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite',
] as const;

export interface RenderCell extends BoxCell {
  grapheme_len?: number;
  hyperlink_id?: number;
}

export interface FastRendererLike extends GhosttyRendererLike {
  fontFamily: string;
  hoveredHyperlinkId?: number;
  currentBuffer?: { getGraphemeString?: (row: number, col: number) => string } | null;
  theme: ITheme & {
    background: string;
    foreground: string;
    cursor: string;
    selectionBackground: string;
    selectionForeground: string;
  };
  palette?: string[];
  setTheme?: (theme: ITheme) => void;
  render?: (
    buffer: unknown,
    forceAll?: boolean,
    viewportY?: number,
    termObj?: unknown,
    scrollbarOpacity?: number,
  ) => void;
  renderLine?: (cells: RenderCell[], row: number, cols: number) => void;
}

export interface FastRendererController {
  renderLine: (cells: RenderCell[], row: number, cols: number) => void;
  applyTheme: (nextTheme: ITheme, isLight: boolean) => void;
}

function parseHexKey(hex: string | undefined): number {
  if (!hex) return -1;
  const s = hex.startsWith('#') ? hex.slice(1) : hex;
  if (s.length === 6) {
    const n = Number.parseInt(s, 16);
    return Number.isNaN(n) ? -1 : n;
  }
  if (s.length === 3) {
    const r = Number.parseInt(s[0] + s[0], 16);
    const g = Number.parseInt(s[1] + s[1], 16);
    const b = Number.parseInt(s[2] + s[2], 16);
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)
      ? -1
      : (r << 16) | (g << 8) | b;
  }
  return -1;
}

export function createFastRenderer(
  renderer: FastRendererLike,
  baseTheme: ITheme,
  initialLight: boolean,
): FastRendererController {
  const baseBgKey = parseHexKey(baseTheme.background);
  const baseFgKey = parseHexKey(baseTheme.foreground);
  const baseAnsiKeys = ANSI_KEYS.map((k) => parseHexKey(baseTheme[k]));

  let lightTheme = initialLight;
  let fgRemap = new Map<number, string>();
  let bgRemap = new Map<number, string>();
  let hasRemap = false;

  let cachedFontSize = -1;
  let cachedFontFamily = '';
  let fonts: [string, string, string, string] = ['', '', '', ''];

  const ensureFonts = () => {
    if (cachedFontSize === renderer.fontSize && cachedFontFamily === renderer.fontFamily) {
      return;
    }
    cachedFontSize = renderer.fontSize;
    cachedFontFamily = renderer.fontFamily;
    const base = `${cachedFontSize}px ${cachedFontFamily}`;
    fonts = [base, `bold ${base}`, `italic ${base}`, `italic bold ${base}`];
  };

  const applyTheme = (nextTheme: ITheme, isLight: boolean) => {
    lightTheme = isLight;
    if (typeof renderer.setTheme === 'function') {
      renderer.setTheme(nextTheme);
    } else {
      renderer.theme = { ...renderer.theme, ...nextTheme };
    }

    const nextFgRemap = new Map<number, string>();
    const nextBgRemap = new Map<number, string>();

    ANSI_KEYS.forEach((key, idx) => {
      const fromKey = baseAnsiKeys[idx];
      const toHex = nextTheme[key];
      if (fromKey < 0 || !toHex) return;
      if (parseHexKey(toHex) !== fromKey) {
        nextFgRemap.set(fromKey, toHex);
        nextBgRemap.set(fromKey, toHex);
      }
    });

    if (baseFgKey >= 0 && nextTheme.foreground) {
      if (parseHexKey(nextTheme.foreground) !== baseFgKey) {
        nextFgRemap.set(baseFgKey, nextTheme.foreground);
      } else {
        nextFgRemap.delete(baseFgKey);
      }
    }
    if (baseBgKey >= 0 && nextTheme.background) {
      if (parseHexKey(nextTheme.background) !== baseBgKey) {
        nextBgRemap.set(baseBgKey, nextTheme.background);
      } else {
        nextBgRemap.delete(baseBgKey);
      }
    }

    fgRemap = nextFgRemap;
    bgRemap = nextBgRemap;
    hasRemap = fgRemap.size > 0 || bgRemap.size > 0;
  };

  const renderLine = (cells: RenderCell[], row: number, cols: number) => {
    ensureFonts();
    const ctx = renderer.ctx;
    const charW = renderer.metrics.width;
    const charH = renderer.metrics.height;
    const y = row * charH;
    const len = cells.length;

    ctx.fillStyle = renderer.theme.background;
    ctx.fillRect(0, y, cols * charW, charH);

    let runColor = '';
    let runX = 0;
    let runW = 0;
    const flushBgRun = () => {
      if (runW > 0 && runColor) {
        ctx.fillStyle = runColor;
        ctx.fillRect(runX, y, runW, charH);
      }
      runColor = '';
      runW = 0;
    };

    for (let c = 0; c < len; c++) {
      const cell = cells[c];
      if (!cell || cell.width === 0) continue;
      const cellW = charW * (cell.width || 1);
      const x = c * charW;
      let bg = '';
      if (renderer.isInSelection(c, row)) {
        bg = renderer.theme.selectionBackground;
      } else if (cell.flags & FLAG_INVERSE) {
        const fgKey = (cell.fg_r << 16) | (cell.fg_g << 8) | cell.fg_b;
        if (fgKey !== 0) {
          bg = (hasRemap && fgRemap.get(fgKey)) || `rgb(${cell.fg_r},${cell.fg_g},${cell.fg_b})`;
        }
      } else {
        const bgKey = (cell.bg_r << 16) | (cell.bg_g << 8) | cell.bg_b;
        if (bgKey !== 0 && bgKey !== baseBgKey) {
          bg = (hasRemap && bgRemap.get(bgKey)) || `rgb(${cell.bg_r},${cell.bg_g},${cell.bg_b})`;
        }
      }

      if (bg === '') {
        if (runW > 0) flushBgRun();
        continue;
      }
      if (bg === runColor && x === runX + runW) {
        runW += cellW;
      } else {
        if (runW > 0) flushBgRun();
        runColor = bg;
        runX = x;
        runW = cellW;
      }
    }
    if (runW > 0) flushBgRun();

    const hoveredLink = renderer.hoveredHyperlinkId || 0;
    const baselineY = y + renderer.metrics.baseline;
    const underlineY = baselineY + 2;
    const strikeY = y + charH / 2;
    let curFont = '';
    let curFill = '';
    let curAlpha = 1;

    for (let c = 0; c < len; c++) {
      const cell = cells[c];
      if (!cell || cell.width === 0 || (cell.flags & FLAG_INVISIBLE) !== 0) continue;
      const cp = cell.codepoint;
      if (cp === KITTY_PLACEHOLDER) continue;

      const hasUnderline = (cell.flags & FLAG_UNDERLINE) !== 0;
      const hasStrike = (cell.flags & FLAG_STRIKETHROUGH) !== 0;
      const hasHoverLink = hoveredLink > 0 && cell.hyperlink_id === hoveredLink;
      const hasDeco = hasUnderline || hasStrike || hasHoverLink;

      if ((cp === 0 || cp === 32) && !cell.grapheme_len && !hasDeco) {
        continue;
      }

      let fill: string;
      if (renderer.isInSelection(c, row)) {
        fill = renderer.theme.selectionForeground;
      } else if (cell.flags & FLAG_INVERSE) {
        const bgKey = (cell.bg_r << 16) | (cell.bg_g << 8) | cell.bg_b;
        fill =
          bgKey === baseBgKey
            ? renderer.theme.background
            : (hasRemap && bgRemap.get(bgKey)) || `rgb(${cell.bg_r},${cell.bg_g},${cell.bg_b})`;
      } else {
        const fgKey = (cell.fg_r << 16) | (cell.fg_g << 8) | cell.fg_b;
        const remapped = hasRemap ? fgRemap.get(fgKey) : undefined;
        if (remapped) {
          fill = remapped;
        } else {
          const bgKey = (cell.bg_r << 16) | (cell.bg_g << 8) | cell.bg_b;
          if (
            lightTheme &&
            (bgKey === 0 || bgKey === baseBgKey) &&
            0.2126 * cell.fg_r + 0.7152 * cell.fg_g + 0.0722 * cell.fg_b > 224
          ) {
            fill = 'rgb(148,163,184)';
          } else {
            fill = `rgb(${cell.fg_r},${cell.fg_g},${cell.fg_b})`;
          }
        }
      }

      if (cp >= 0x2500 && cp <= 0x259f) {
        if (curAlpha !== 1) {
          ctx.globalAlpha = 1;
          curAlpha = 1;
        }
        if (renderBoxOrBlockCell(renderer, cell, c, row, fill)) {
          curFill = '';
          curAlpha = 1;
          continue;
        }
      }

      const fontIdx = (cell.flags & FLAG_BOLD ? 1 : 0) | (cell.flags & FLAG_ITALIC ? 2 : 0);
      const nextFont = fonts[fontIdx];
      if (curFont !== nextFont) {
        curFont = nextFont;
        ctx.font = nextFont;
      }

      if (curFill !== fill) {
        curFill = fill;
        ctx.fillStyle = fill;
      }

      const alpha = cell.flags & FLAG_FAINT ? 0.5 : 1;
      if (curAlpha !== alpha) {
        curAlpha = alpha;
        ctx.globalAlpha = alpha;
      }

      const x = c * charW;
      if (cell.grapheme_len && cell.grapheme_len > 0 && renderer.currentBuffer?.getGraphemeString) {
        ctx.fillText(renderer.currentBuffer.getGraphemeString(row, c), x, baselineY);
      } else if (cp > 32) {
        ctx.fillText(cp < 128 ? ASCII_CHARS[cp] : String.fromCodePoint(cp), x, baselineY);
      }

      if (hasDeco) {
        const cellW = charW * (cell.width || 1);
        ctx.strokeStyle = fill;
        ctx.lineWidth = 1;
        if (hasUnderline || hasHoverLink) {
          ctx.beginPath();
          ctx.moveTo(x, underlineY);
          ctx.lineTo(x + cellW, underlineY);
          ctx.stroke();
        }
        if (hasStrike) {
          ctx.beginPath();
          ctx.moveTo(x, strikeY);
          ctx.lineTo(x + cellW, strikeY);
          ctx.stroke();
        }
      }
    }

    if (curAlpha !== 1) {
      ctx.globalAlpha = 1;
    }
  };

  return { renderLine, applyTheme };
}
