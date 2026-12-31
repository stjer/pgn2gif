// Node 검증: PGN 파싱 → 렌더 → GIF 인코딩 (npm test)
import fs from 'node:fs';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { parsePgn } from '../src/pgn.js';
import { drawFrame, canvasSize, GLYPH_LIST } from '../src/render.js';
import { encodeGif, computeDelays } from '../src/gif.js';
import { inspectGif } from '../src/media.js';
import { PIECE_SVG } from '../src/pieces.js';

const assert = (c, m) => { if (!c) { console.error('FAIL:', m); process.exit(1); } };
fs.mkdirSync('scripts/out', { recursive: true });

// 1) 파서
const plain = '1. d4 e6 2. c4 f5 3. Nc3 Nf6 4. g4 fxg4 5. e4 Bb4 6. e5 Ne4 7. Qxg4 Nxc3 8. a3 Na2+ 9. axb4 Nxc1 10. Qxg7 Rf8 11. Qxh7 Nb3 12. Qh5+ Ke7 13. Ra3 Nxd4 14. Rg3 Nf5 15. Bd3 Nxg3 16. hxg3 d5 17. exd6+ Qxd6 18. Qg5+ Ke8 19. Bg6+ Kd7 20. Rh7+ Kc6 21. Qb5# *';
const p1 = parsePgn(plain);
assert(p1.states.length === 42, '41 plies + start');
assert(!p1.hasEval, 'no eval');
assert(p1.states[41].san === 'Qb5#' && p1.states[41].eval.mate === 1, 'mate eval');

const annotated = `1. d4 { [%eval 0.15] } 1... e6 { [%eval 0.42] } 2. c4 { [%eval 0.16] } 2... f5 { [%eval 0.41] } 3. Nc3 { [%eval 0.41] } 3... Nf6 { [%eval 0.52] } 4. g4?! { [%eval -0.44] } 4... fxg4?! { [%eval 0.13] } 5. e4 { [%eval 0.0] } 5... Bb4? { [%eval 1.14] } 6. e5! { [%eval 1.64] } 6... Ne4 { [%eval 1.18] } 7. Qxg4! { [%eval 1.68] } 7... Nxc3 { [%eval 1.63] } 8. a3! { [%eval 1.77] } 8... Na2+ { [%eval 1.6] } 9. axb4 { [%eval 1.82] } 9... Nxc1! { [%eval 1.69] } 10. Qxg7 { [%eval 1.76] } 10... Rf8! { [%eval 1.67] } 11. Qxh7 { [%eval 1.49] } 11... Nb3?? { [%eval 5.51] } 12. Qh5+ { [%eval 5.3] } 12... Ke7 { [%eval 5.34] } 13. Ra3 { [%eval 5.0] } 13... Nxd4?! { [%eval 7.77] } 14. Rg3 { [%eval 5.78] } 14... Nf5?! { [%eval 8.03] } 15. Bd3!? { [%eval 8.17] } 15... Nxg3? { [%eval #11] } 16. hxg3 { [%eval #10] } 16... d5 { [%eval #10] } 17. exd6+ { [%eval #9] } 17... Qxd6 { [%eval #8] } 18. Qg5+! { [%eval #7] } 18... Ke8 { [%eval #7] } 19. Bg6+ { [%eval #6] } 19... Kd7 { [%eval #4] } 20. Rh7+! { [%eval #3] } 20... Kc6 { [%eval #1] } 21. Qb5# { [%eval #0] } { cls:red } *`;
const p2 = parsePgn(annotated);
assert(p2.hasEval, 'has eval');
assert(p2.states[7].glyph === '?!' && p2.states[7].eval.cp === -44, 'move suffix and eval');
assert(p2.states[8].glyph === '?!' && p2.states[8].eval.cp === 13, 'black move suffix and eval');
assert(p2.states[10].glyph === '?' && p2.states[10].eval.cp === 114, 'question glyph and eval');
assert(p2.states[11].glyph === '!' && p2.states[11].eval.cp === 164, 'exclamation glyph and eval');
let threw = false; try { parsePgn('1. e4 e5 2. Ke4'); } catch { threw = true; }
assert(threw, 'invalid move throws');
console.log('parser OK');

// 1b) GIF header preflight runs before the third-party decoder allocates frame objects.
function gifFixture(frameCount, width = 1, height = 1) {
  const bytes = [...Buffer.from('GIF89a'), width & 255, width >> 8, height & 255, height >> 8, 0, 0, 0];
  for (let i = 0; i < frameCount; i++) bytes.push(0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 1, 0, 0);
  bytes.push(0x3b);
  return Uint8Array.from(bytes).buffer;
}
assert(inspectGif(gifFixture(2)).frames === 2, 'GIF block count');
let oversizedGif = false;
try { inspectGif(gifFixture(1001)); } catch { oversizedGif = true; }
assert(oversizedGif, 'GIF frame cap before decoding');
let hugeGif = false;
try { inspectGif(gifFixture(1, 3000, 3000)); } catch { hugeGif = true; }
assert(hugeGif, 'GIF pixel cap before decoding');
console.log('GIF input limits OK');

// 2) 렌더 + GIF
const pieces = {};
for (const [k, svg] of Object.entries(PIECE_SVG)) pieces[k] = await loadImage(Buffer.from(svg));
const assets = { pieces, glyphImages: {} };
const showBar = true, size = 360;
const { w, h } = canvasSize(size, showBar);
const cv = createCanvas(w, h), ctx = cv.getContext('2d');
const opt = { size, orientation: 'white', showBar, showGlyph: true, showCoords: true };

const states = p2.states.slice(3, 19);
const delays = computeDelays(states.map((s) => s.ply), [{ from: 5, to: 9, ms: 300 }], 800, 800, 2500);
assert(delays[1] === 800 && delays[2] === 300 && delays[states.length - 1] === 2500, 'delays');
const bytes = await encodeGif({ ctx, width: w, height: h, count: states.length, delays,
  draw: (i) => drawFrame(ctx, states[i], opt, assets) });
fs.writeFileSync('scripts/out/test.gif', bytes);
assert(String.fromCharCode(...bytes.slice(0, 6)) === 'GIF89a', 'gif header');
console.log('gif OK', states.length, 'frames', bytes.length, 'bytes');

// 스냅샷 (글리프별 / 흑 시점)
for (const [name, idx, o] of [['white', 13, opt], ['black', 13, { ...opt, orientation: 'black' }], ['bright', 17, opt]]) {
  const st = p2.states[idx];
  drawFrame(ctx, st, o, assets);
  fs.writeFileSync(`scripts/out/${name}.png`, cv.toBuffer('image/png'));
}
console.log('ALL OK', GLYPH_LIST.length);
