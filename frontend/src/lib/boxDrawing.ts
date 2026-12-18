const FLAG_INVERSE = 16;
const FLAG_INVISIBLE = 32;
const FLAG_FAINT = 128;

export interface BoxCell {
  codepoint: number;
  width: number;
  flags: number;
  fg_r: number;
  fg_g: number;
  fg_b: number;
  bg_r: number;
  bg_g: number;
  bg_b: number;
}

export interface GhosttyRendererLike {
  ctx: CanvasRenderingContext2D;
  metrics: { width: number; height: number; baseline: number };
  fontSize: number;
  devicePixelRatio: number;
  theme: { selectionForeground: string };
  isInSelection: (col: number, row: number) => boolean;
  rgbToCSS: (r: number, g: number, b: number) => string;
}

// Arm weights per direction: [left, right, up, down] where 0 = none, 1 = light, 2 = heavy.
const LINE_ARMS: Record<number, readonly [number, number, number, number]> = {
  0x2500: [1, 1, 0, 0], // ─
  0x2501: [2, 2, 0, 0], // ━
  0x2502: [0, 0, 1, 1], // │
  0x2503: [0, 0, 2, 2], // ┃
  0x250c: [0, 1, 0, 1], // ┌
  0x250d: [0, 2, 0, 1], // ┍
  0x250e: [0, 1, 0, 2], // ┎
  0x250f: [0, 2, 0, 2], // ┏
  0x2510: [1, 0, 0, 1], // ┐
  0x2511: [2, 0, 0, 1], // ┑
  0x2512: [1, 0, 0, 2], // ┒
  0x2513: [2, 0, 0, 2], // ┓
  0x2514: [0, 1, 1, 0], // └
  0x2515: [0, 2, 1, 0], // ┕
  0x2516: [0, 1, 2, 0], // ┖
  0x2517: [0, 2, 2, 0], // ┗
  0x2518: [1, 0, 1, 0], // ┘
  0x2519: [2, 0, 1, 0], // ┙
  0x251a: [1, 0, 2, 0], // ┚
  0x251b: [2, 0, 2, 0], // ┛
  0x251c: [0, 1, 1, 1], // ├
  0x251d: [0, 2, 1, 1], // ┝
  0x251e: [0, 1, 2, 1], // ┞
  0x251f: [0, 1, 1, 2], // ┟
  0x2520: [0, 1, 2, 2], // ┠
  0x2521: [0, 2, 2, 1], // ┡
  0x2522: [0, 2, 1, 2], // ┢
  0x2523: [0, 2, 2, 2], // ┣
  0x2524: [1, 0, 1, 1], // ┤
  0x2525: [2, 0, 1, 1], // ┥
  0x2526: [1, 0, 2, 1], // ┦
  0x2527: [1, 0, 1, 2], // ┧
  0x2528: [1, 0, 2, 2], // ┨
  0x2529: [2, 0, 2, 1], // ┩
  0x252a: [2, 0, 1, 2], // ┪
  0x252b: [2, 0, 2, 2], // ┫
  0x252c: [1, 1, 0, 1], // ┬
  0x252d: [2, 1, 0, 1], // ┭
  0x252e: [1, 2, 0, 1], // ┮
  0x252f: [2, 2, 0, 1], // ┯
  0x2530: [1, 1, 0, 2], // ┰
  0x2531: [2, 1, 0, 2], // ┱
  0x2532: [1, 2, 0, 2], // ┲
  0x2533: [2, 2, 0, 2], // ┳
  0x2534: [1, 1, 1, 0], // ┴
  0x2535: [2, 1, 1, 0], // ┵
  0x2536: [1, 2, 1, 0], // ┶
  0x2537: [2, 2, 1, 0], // ┷
  0x2538: [1, 1, 2, 0], // ┸
  0x2539: [2, 1, 2, 0], // ┹
  0x253a: [1, 2, 2, 0], // ┺
  0x253b: [2, 2, 2, 0], // ┻
  0x253c: [1, 1, 1, 1], // ┼
  0x253d: [2, 1, 1, 1], // ┽
  0x253e: [1, 2, 1, 1], // ┾
  0x253f: [2, 2, 1, 1], // ┿
  0x2540: [1, 1, 2, 1], // ╀
  0x2541: [1, 1, 1, 2], // ╁
  0x2542: [1, 1, 2, 2], // ╂
  0x2543: [2, 1, 2, 1], // ╃
  0x2544: [1, 2, 2, 1], // ╄
  0x2545: [2, 1, 1, 2], // ╅
  0x2546: [1, 2, 1, 2], // ╆
  0x2547: [2, 2, 2, 1], // ╇
  0x2548: [2, 2, 1, 2], // ╈
  0x2549: [2, 1, 2, 2], // ╉
  0x254a: [1, 2, 2, 2], // ╊
  0x254b: [2, 2, 2, 2], // ╋
  0x2574: [1, 0, 0, 0], // ╴
  0x2575: [0, 0, 1, 0], // ╵
  0x2576: [0, 1, 0, 0], // ╶
  0x2577: [0, 0, 0, 1], // ╷
  0x2578: [2, 0, 0, 0], // ╸
  0x2579: [0, 0, 2, 0], // ╹
  0x257a: [0, 2, 0, 0], // ╺
  0x257b: [0, 0, 0, 2], // ╻
  0x257c: [1, 2, 0, 0], // ╼
  0x257d: [0, 0, 1, 2], // ╽
  0x257e: [2, 1, 0, 0], // ╾
  0x257f: [0, 0, 2, 1], // ╿
};

// Double/mixed box-drawing: [left, right, up, down] where 0 = none, 1 = single, 2 = double.
const DOUBLE_ARMS: Record<number, readonly [number, number, number, number]> = {
  0x2550: [2, 2, 0, 0], // ═
  0x2551: [0, 0, 2, 2], // ║
  0x2552: [0, 2, 0, 1], // ╒
  0x2553: [0, 1, 0, 2], // ╓
  0x2554: [0, 2, 0, 2], // ╔
  0x2555: [2, 0, 0, 1], // ╕
  0x2556: [1, 0, 0, 2], // ╖
  0x2557: [2, 0, 0, 2], // ╗
  0x2558: [0, 2, 1, 0], // ╘
  0x2559: [0, 1, 2, 0], // ╙
  0x255a: [0, 2, 2, 0], // ╚
  0x255b: [2, 0, 1, 0], // ╛
  0x255c: [1, 0, 2, 0], // ╜
  0x255d: [2, 0, 2, 0], // ╝
  0x255e: [0, 2, 1, 1], // ╞
  0x255f: [0, 1, 2, 2], // ╟
  0x2560: [0, 2, 2, 2], // ╠
  0x2561: [2, 0, 1, 1], // ╡
  0x2562: [1, 0, 2, 2], // ╢
  0x2563: [2, 0, 2, 2], // ╣
  0x2564: [2, 2, 0, 1], // ╤
  0x2565: [1, 1, 0, 2], // ╥
  0x2566: [2, 2, 0, 2], // ╦
  0x2567: [2, 2, 1, 0], // ╧
  0x2568: [1, 1, 2, 0], // ╨
  0x2569: [2, 2, 2, 0], // ╩
  0x256a: [2, 2, 1, 1], // ╪
  0x256b: [1, 1, 2, 2], // ╫
  0x256c: [2, 2, 2, 2], // ╬
};

const QUADRANT_BITS: Record<number, number> = {
  0x2596: 0b0100, // ▖ LL
  0x2597: 0b1000, // ▗ LR
  0x2598: 0b0001, // ▘ UL
  0x2599: 0b1101, // ▙ UL+LL+LR
  0x259a: 0b1001, // ▚ UL+LR
  0x259b: 0b0111, // ▛ UL+UR+LL
  0x259c: 0b1011, // ▜ UL+UR+LR
  0x259d: 0b0010, // ▝ UR
  0x259e: 0b0110, // ▞ UR+LL
  0x259f: 0b1110, // ▟ UR+LL+LR
};

export function renderBoxOrBlockCell(
  renderer: GhosttyRendererLike,
  cell: BoxCell,
  col: number,
  row: number,
  overrideFill?: string,
): boolean {
  const cp = cell.codepoint;
  if (cp < 0x2500 || cp > 0x259f) {
    return false;
  }
  if (cell.flags & FLAG_INVISIBLE) {
    return true;
  }

  const ctx = renderer.ctx;
  const w = renderer.metrics.width * (cell.width || 1);
  const h = renderer.metrics.height;
  const x = col * renderer.metrics.width;
  const y = row * renderer.metrics.height;
  const dpr = renderer.devicePixelRatio || window.devicePixelRatio || 1;
  const snap = (v: number) => Math.round(v * dpr) / dpr;

  const tLight = Math.max(1 / dpr, Math.round(Math.max(1, renderer.fontSize / 14) * dpr) / dpr);
  const tHeavy = Math.max(tLight * 2, Math.round(tLight * 2 * dpr) / dpr);

  const cxLight = snap(x + w / 2 - tLight / 2);
  const cyLight = snap(y + h / 2 - tLight / 2);
  const cxHeavy = snap(x + w / 2 - tHeavy / 2);
  const cyHeavy = snap(y + h / 2 - tHeavy / 2);
  const xMid = cxLight + tLight / 2;
  const yMid = cyLight + tLight / 2;

  let fill: string;
  if (overrideFill) {
    fill = overrideFill;
  } else if (renderer.isInSelection(col, row)) {
    fill = renderer.theme.selectionForeground;
  } else if (cell.flags & FLAG_INVERSE) {
    fill = renderer.rgbToCSS(cell.bg_r, cell.bg_g, cell.bg_b);
  } else {
    fill = renderer.rgbToCSS(cell.fg_r, cell.fg_g, cell.fg_b);
  }

  const baseAlpha = cell.flags & FLAG_FAINT ? 0.5 : 1;
  ctx.fillStyle = fill;
  ctx.strokeStyle = fill;
  ctx.globalAlpha = baseAlpha;

  const finish = (handled: boolean) => {
    if (ctx.globalAlpha !== 1) ctx.globalAlpha = 1;
    return handled;
  };

  // Standard light/heavy box-drawing lines, corners, tees, crosses, half-lines
  const arms = LINE_ARMS[cp];
  if (arms) {
    const [left, right, up, down] = arms;
    const maxV = Math.max(up, down);
    const maxH = Math.max(left, right);
    const vLeft = maxV === 2 ? cxHeavy : cxLight;
    const vRight = vLeft + (maxV === 2 ? tHeavy : tLight);
    const hTop = maxH === 2 ? cyHeavy : cyLight;
    const hBot = hTop + (maxH === 2 ? tHeavy : tLight);

    if (left > 0 && right > 0 && left === right) {
      const th = left === 2 ? tHeavy : tLight;
      const top = left === 2 ? cyHeavy : cyLight;
      ctx.fillRect(x, top, w, th);
    } else {
      if (left > 0) {
        const th = left === 2 ? tHeavy : tLight;
        const top = left === 2 ? cyHeavy : cyLight;
        ctx.fillRect(x, top, vRight - x, th);
      }
      if (right > 0) {
        const th = right === 2 ? tHeavy : tLight;
        const top = right === 2 ? cyHeavy : cyLight;
        ctx.fillRect(vLeft, top, x + w - vLeft, th);
      }
    }

    if (up > 0 && down > 0 && up === down) {
      const tw = up === 2 ? tHeavy : tLight;
      const l = up === 2 ? cxHeavy : cxLight;
      ctx.fillRect(l, y, tw, h);
    } else {
      if (up > 0) {
        const tw = up === 2 ? tHeavy : tLight;
        const l = up === 2 ? cxHeavy : cxLight;
        ctx.fillRect(l, y, tw, hBot - y);
      }
      if (down > 0) {
        const tw = down === 2 ? tHeavy : tLight;
        const l = down === 2 ? cxHeavy : cxLight;
        ctx.fillRect(l, hTop, tw, y + h - hTop);
      }
    }
    return finish(true);
  }

  // Rounded corners ╭ ╮ ╯ ╰
  if (cp >= 0x256d && cp <= 0x2570) {
    const r = Math.min(w / 2, h / 2) * 0.85;
    ctx.lineWidth = tLight;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    if (cp === 0x256d) {
      ctx.moveTo(x + w, yMid);
      ctx.lineTo(xMid + r, yMid);
      ctx.quadraticCurveTo(xMid, yMid, xMid, yMid + r);
      ctx.lineTo(xMid, y + h);
    } else if (cp === 0x256e) {
      ctx.moveTo(x, yMid);
      ctx.lineTo(xMid - r, yMid);
      ctx.quadraticCurveTo(xMid, yMid, xMid, yMid + r);
      ctx.lineTo(xMid, y + h);
    } else if (cp === 0x256f) {
      ctx.moveTo(x, yMid);
      ctx.lineTo(xMid - r, yMid);
      ctx.quadraticCurveTo(xMid, yMid, xMid, yMid - r);
      ctx.lineTo(xMid, y);
    } else {
      ctx.moveTo(x + w, yMid);
      ctx.lineTo(xMid + r, yMid);
      ctx.quadraticCurveTo(xMid, yMid, xMid, yMid - r);
      ctx.lineTo(xMid, y);
    }
    ctx.stroke();
    return finish(true);
  }

  // Double & single/double mixed box-drawing lines
  const dArms = DOUBLE_ARMS[cp];
  if (dArms) {
    const [left, right, up, down] = dArms;
    const gap = Math.max(tLight * 1.5, snap(Math.min(w, h) * 0.16));
    const halfOff = snap((gap + tLight) / 2);
    const vx1 = snap(xMid - halfOff - tLight / 2);
    const vx2 = snap(xMid + halfOff - tLight / 2);
    const hy1 = snap(yMid - halfOff - tLight / 2);
    const hy2 = snap(yMid + halfOff - tLight / 2);

    const hasDoubleV = up === 2 || down === 2;
    const hasDoubleH = left === 2 || right === 2;
    const vMin = hasDoubleV ? vx1 : cxLight;
    const vMax = hasDoubleV ? vx2 + tLight : cxLight + tLight;
    const hMin = hasDoubleH ? hy1 : cyLight;
    const hMax = hasDoubleH ? hy2 + tLight : cyLight + tLight;

    if (left === 1) {
      ctx.fillRect(x, cyLight, vMin + tLight - x, tLight);
    } else if (left === 2) {
      const topEnd = up > 0 ? vMin + tLight : vMax;
      const botEnd = down > 0 ? vMin + tLight : vMax;
      ctx.fillRect(x, hy1, topEnd - x, tLight);
      ctx.fillRect(x, hy2, botEnd - x, tLight);
    }

    if (right === 1) {
      ctx.fillRect(vMax - tLight, cyLight, x + w - (vMax - tLight), tLight);
    } else if (right === 2) {
      const topStart = up > 0 ? vMax - tLight : vMin;
      const botStart = down > 0 ? vMax - tLight : vMin;
      ctx.fillRect(topStart, hy1, x + w - topStart, tLight);
      ctx.fillRect(botStart, hy2, x + w - botStart, tLight);
    }

    if (up === 1) {
      ctx.fillRect(cxLight, y, tLight, hMin + tLight - y);
    } else if (up === 2) {
      const leftEnd = left > 0 ? hMin + tLight : hMax;
      const rightEnd = right > 0 ? hMin + tLight : hMax;
      ctx.fillRect(vx1, y, tLight, leftEnd - y);
      ctx.fillRect(vx2, y, tLight, rightEnd - y);
    }

    if (down === 1) {
      ctx.fillRect(cxLight, hMax - tLight, tLight, y + h - (hMax - tLight));
    } else if (down === 2) {
      const leftStart = left > 0 ? hMax - tLight : hMin;
      const rightStart = right > 0 ? hMax - tLight : hMin;
      ctx.fillRect(vx1, leftStart, tLight, y + h - leftStart);
      ctx.fillRect(vx2, rightStart, tLight, y + h - rightStart);
    }
    return finish(true);
  }

  // Dashed horizontal & vertical lines (┄ ┅ ┆ ┇ ┈ ┉ ┊ ┋ ╌ ╍ ╎ ╏)
  if ((cp >= 0x2504 && cp <= 0x250b) || (cp >= 0x254c && cp <= 0x254f)) {
    const isHeavy = cp % 2 === 1;
    const isVert =
      cp === 0x2506 || cp === 0x2507 || cp === 0x250a || cp === 0x250b || cp === 0x254e || cp === 0x254f;
    const count = cp >= 0x254c ? 2 : cp >= 0x2508 ? 4 : 3;
    const th = isHeavy ? tHeavy : tLight;
    if (isVert) {
      const seg = h / count;
      const dashLen = seg * 0.6;
      const l = isHeavy ? cxHeavy : cxLight;
      for (let i = 0; i < count; i++) {
        ctx.fillRect(l, y + i * seg + seg * 0.2, th, dashLen);
      }
    } else {
      const seg = w / count;
      const dashLen = seg * 0.6;
      const t = isHeavy ? cyHeavy : cyLight;
      for (let i = 0; i < count; i++) {
        ctx.fillRect(x + i * seg + seg * 0.2, t, dashLen, th);
      }
    }
    return finish(true);
  }

  // Diagonals ╱ ╲ ╳
  if (cp >= 0x2571 && cp <= 0x2573) {
    ctx.lineWidth = tLight;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    if (cp === 0x2571 || cp === 0x2573) {
      ctx.moveTo(x + w, y);
      ctx.lineTo(x, y + h);
    }
    if (cp === 0x2572 || cp === 0x2573) {
      ctx.moveTo(x, y);
      ctx.lineTo(x + w, y + h);
    }
    ctx.stroke();
    return finish(true);
  }

  // Block Elements U+2580..U+259F
  if (cp === 0x2580) {
    ctx.fillRect(x, y, w, snap(h / 2));
    return finish(true);
  }
  if (cp >= 0x2581 && cp <= 0x2588) {
    const frac = (cp - 0x2580) / 8;
    const bh = cp === 0x2588 ? h : snap(h * frac);
    ctx.fillRect(x, y + h - bh, w, bh);
    return finish(true);
  }
  if (cp >= 0x2589 && cp <= 0x258f) {
    const frac = (0x2590 - cp) / 8;
    ctx.fillRect(x, y, snap(w * frac), h);
    return finish(true);
  }
  if (cp === 0x2590) {
    const half = snap(w / 2);
    ctx.fillRect(x + half, y, w - half, h);
    return finish(true);
  }
  if (cp >= 0x2591 && cp <= 0x2593) {
    const shadeAlpha = cp === 0x2591 ? 0.25 : cp === 0x2592 ? 0.5 : 0.75;
    ctx.globalAlpha = baseAlpha * shadeAlpha;
    ctx.fillRect(x, y, w, h);
    return finish(true);
  }
  if (cp === 0x2594) {
    ctx.fillRect(x, y, w, Math.max(tLight, snap(h / 8)));
    return finish(true);
  }
  if (cp === 0x2595) {
    const rw = Math.max(tLight, snap(w / 8));
    ctx.fillRect(x + w - rw, y, rw, h);
    return finish(true);
  }
  const quad = QUADRANT_BITS[cp];
  if (quad !== undefined) {
    const hw = snap(w / 2);
    const hh = snap(h / 2);
    if (quad & 0b0001) ctx.fillRect(x, y, hw, hh);
    if (quad & 0b0010) ctx.fillRect(x + hw, y, w - hw, hh);
    if (quad & 0b0100) ctx.fillRect(x, y + hh, hw, h - hh);
    if (quad & 0b1000) ctx.fillRect(x + hw, y + hh, w - hw, h - hh);
    return finish(true);
  }

  return finish(false);
}
