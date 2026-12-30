/** 순수 Canvas 2D 렌더링 (브라우저/Node canvas 모두 동작). */

export const GLYPH_COLOR = {
  '!!': '#26a69a', '!': '#4285f4', '!?': '#8e44ad',
  '?!': '#f0be28', '?': '#f57c00', '??': '#d32f2f',
};
export const GLYPH_LIST = ['!!', '!', '!?', '?!', '?', '??'];

export const THEMES = [
  ['우드', '#f0d9b5', '#b58863'],
  ['그린', '#eeeed2', '#779556'],
  ['블루', '#dee8ed', '#6385a4'],
  ['라일락', '#ede5f4', '#9578ae'],
  ['그레이', '#e8e9e9', '#82888b'],
];
const FONT = 'bold {s}px "DejaVu Sans", "Segoe UI", Arial, sans-serif';
const font = (s) => FONT.replace('{s}', Math.round(s));

export function barWidth(size) { return Math.max(14, Math.round(size / 18)); }
export function canvasSize(size, showBar) {
  return { w: size + (showBar ? barWidth(size) : 0), h: size };
}

/** 백이 차지하는 비율 0..1 (lichess 승률 공식) */
export function whiteShare(ev) {
  if (!ev) return 0.5;
  if ('mate' in ev) return ev.mate < 0 ? 0 : 1;
  const cp = Math.max(-1000, Math.min(1000, ev.cp));
  return (50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1)) / 100;
}
export function evalLabel(ev) {
  if (!ev) return '';
  if ('mate' in ev) return ev.mate === 0 ? '#' : `M${Math.abs(ev.mate)}`;
  return (Math.abs(ev.cp) / 100).toFixed(1);
}

function sqXY(file, rank, s, whiteBottom) {
  const c = whiteBottom ? file : 7 - file;
  const r = whiteBottom ? 7 - rank : rank;
  return [c * s, r * s];
}
const sqIndex = (name) => [name.charCodeAt(0) - 97, parseInt(name[1], 10) - 1];

function drawGlyph(ctx, to, glyph, size, whiteBottom, custom) {
  const s = size / 8;
  const [f, r] = sqIndex(to);
  const [x, y] = sqXY(f, r, s, whiteBottom);
  const d = s * (custom ? 0.45 : 0.46);
  const px = Math.min(x + s - d * 0.7, size - d);
  const py = Math.max(y - d * 0.3, 0);
  if (custom) {
    ctx.drawImage(custom, px, py, d, d);
    return;
  }
  ctx.beginPath();
  ctx.arc(px + d / 2, py + d / 2, d / 2, 0, Math.PI * 2);
  ctx.fillStyle = GLYPH_COLOR[glyph];
  ctx.fill();
  ctx.lineWidth = Math.max(1, d / 14);
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = font(d * (glyph.length > 1 ? 0.5 : 0.62));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(glyph, px + d / 2, py + d / 2 + d * 0.04);
}

function drawEvalBar(ctx, w, size, ev, whiteBottom) {
  ctx.fillStyle = '#403d39';
  ctx.fillRect(0, 0, w, size);
  const h = Math.round(size * whiteShare(ev));
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, whiteBottom ? size - h : 0, w, h);
  ctx.fillStyle = 'rgba(150,150,150,1)';
  ctx.fillRect(0, size / 2 - 0.5, w, 1);
  const label = evalLabel(ev);
  if (!label) return;
  const whiteAhead = whiteShare(ev) >= 0.5;
  const atBottom = whiteAhead === whiteBottom;
  ctx.font = font(Math.max(8, w * 0.42));
  ctx.textAlign = 'center';
  ctx.textBaseline = atBottom ? 'bottom' : 'top';
  ctx.fillStyle = whiteAhead ? '#282828' : '#ebebeb';
  ctx.fillText(label, w / 2, atBottom ? size - 3 : 3);
}

/**
 * state: pgn.js 의 state
 * opt:   { size, orientation:'white'|'black', showBar, showGlyph, showCoords }
 * assets:{ pieces:{wp:Image,...}, glyphImages:{'??':Image|ImageBitmap} }
 */
export function drawFrame(ctx, state, opt, assets) {
  const { size, showBar } = opt;
  const LIGHT = opt.light ?? THEMES[0][1];
  const DARK = opt.dark ?? THEMES[0][2];
  const whiteBottom = opt.orientation !== 'black';
  const s = size / 8;
  const bw = showBar ? barWidth(size) : 0;

  ctx.save();
  ctx.clearRect(0, 0, size + bw, size);
  if (showBar) drawEvalBar(ctx, bw, size, state.eval, whiteBottom);

  ctx.translate(bw, 0);
  // 칸
  for (let f = 0; f < 8; f++) {
    for (let r = 0; r < 8; r++) {
      const [x, y] = sqXY(f, r, s, whiteBottom);
      ctx.fillStyle = (f + r) % 2 === 1 ? LIGHT : DARK;
      ctx.fillRect(x, y, s, s);
    }
  }
  // 마지막 수 하이라이트
  ctx.fillStyle = 'rgba(155,199,0,0.41)';
  for (const sq of [state.from, state.to]) {
    if (!sq) continue;
    const [x, y] = sqXY(...sqIndex(sq), s, whiteBottom);
    ctx.fillRect(x, y, s, s);
  }
  // 체크
  if (state.check) {
    const [x, y] = sqXY(...sqIndex(state.check), s, whiteBottom);
    const g = ctx.createRadialGradient(x + s / 2, y + s / 2, 0, x + s / 2, y + s / 2, s * 0.7);
    g.addColorStop(0, 'rgba(255,0,0,1)');
    g.addColorStop(0.25, 'rgba(231,0,0,1)');
    g.addColorStop(0.89, 'rgba(169,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, s, s);
  }
  // 좌표 (아래 행에 파일, 왼쪽 열에 랭크)
  if (opt.showCoords) {
    ctx.font = font(s * 0.17);
    const sqColor = (f, r) => ((f + r) % 2 === 1 ? LIGHT : DARK);
    const opposite = (c) => (c === LIGHT ? DARK : LIGHT);
    for (let i = 0; i < 8; i++) {
      const file = whiteBottom ? i : 7 - i;
      const bottomRank = whiteBottom ? 0 : 7;
      ctx.fillStyle = opposite(sqColor(file, bottomRank));
      ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
      ctx.fillText('abcdefgh'[file], i * s + s - 3, size - 2);

      const rank = whiteBottom ? 7 - i : i;
      const leftFile = whiteBottom ? 0 : 7;
      ctx.fillStyle = opposite(sqColor(leftFile, rank));
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.fillText(String(rank + 1), 3, i * s + 2);
    }
  }
  // 기물
  for (let row = 0; row < 8; row++) {
    for (let file = 0; file < 8; file++) {
      const p = state.board[row][file];
      if (!p) continue;
      const [x, y] = sqXY(file, 7 - row, s, whiteBottom);
      ctx.drawImage(assets.pieces[p.color + p.type], x, y, s, s);
    }
  }
  // 글리프
  if (opt.showGlyph && state.to && state.glyph) {
    drawGlyph(ctx, state.to, state.glyph, size, whiteBottom, assets.glyphImages?.[state.glyph]);
  }
  ctx.restore();
}
