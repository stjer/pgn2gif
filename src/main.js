import { parsePgn } from './pgn.js';
import { drawFrame, canvasSize, GLYPH_LIST, GLYPH_COLOR } from './render.js';
import { encodeGif, computeDelays } from './gif.js';
import { PIECE_SVG } from './pieces.js';
import { SAMPLES } from './samples.js';

const $ = (id) => document.getElementById(id);
const el = Object.fromEntries(
  ['pgn', 'pgn-status', 'preview', 'btn-prev', 'btn-play', 'btn-next', 'scrub', 'frame-info',
   'btn-set-start', 'btn-set-end', 'moves', 'start', 'end', 'size', 'orientation', 'delay',
   'first-delay', 'end-delay', 'eval-bar', 'show-glyph', 'show-coords', 'segments', 'btn-add-seg',
    'glyph-images', 'btn-make', 'progress', 'make-status', 'result', 'result-img', 'download',
    'glyph-select', 'btn-set-glyph']
    .map((id) => [id, $(id)]),
);

const pieces = {};
const glyphImages = {};
let parsed = null;
let cur = 0;
let segments = [{ from: 1, to: 10, ms: 400 }];
let playTimer = null;
let resultUrl = null;

const int = (v, d) => (Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : d);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ------------------------------------------------------------ 옵션 / 구간
function opts() {
  const mode = el['eval-bar'].value;
  return {
    size: clamp(int(el.size.value, 480), 200, 900),
    orientation: el.orientation.value,
    showBar: mode === 'on' || (mode === 'auto' && !!parsed?.hasEval),
    showGlyph: el['show-glyph'].checked,
    showCoords: el['show-coords'].checked,
  };
}
const total = () => (parsed ? parsed.states.length - 1 : 0);
function range() {
  const t = total();
  const s = clamp(int(el.start.value, 1), 1, Math.max(t, 1));
  const e = clamp(int(el.end.value, t), s, Math.max(t, 1));
  return { s, e };
}
function currentDelays() {
  const { s, e } = range();
  const plies = [];
  for (let p = s - 1; p <= e; p++) plies.push(p);
  return computeDelays(plies, segments, int(el.delay.value, 800),
    int(el['first-delay'].value, 800), int(el['end-delay'].value, 2500));
}

// ------------------------------------------------------------ 미리보기
const pctx = el.preview.getContext('2d');
function renderPreview() {
  if (!parsed) return;
  const o = opts();
  const { w, h } = canvasSize(o.size, o.showBar);
  if (el.preview.width !== w || el.preview.height !== h) {
    el.preview.width = w; el.preview.height = h;
  }
  drawFrame(pctx, parsed.states[cur], o, { pieces, glyphImages });
  updateInfo();
  updateMovesHighlight();
}
function updateInfo() {
  const { s, e } = range();
  const st = parsed.states[cur];
  const frames = e - s + 2;
  const sec = currentDelays().reduce((a, b) => a + b, 0) / 1000;
  const ev = st.eval ? ('mate' in st.eval ? ` · #${st.eval.mate}` : ` · eval ${(st.eval.cp / 100).toFixed(2)}`) : '';
  el['frame-info'].textContent =
    `${st.ply}/${total()}수 ${st.san ?? '(시작 포지션)'}${st.glyph ?? ''}${ev}  |  구간 ${s}~${e} · ${frames}프레임 · 약 ${sec.toFixed(1)}초`;
}
function setCur(i) {
  cur = clamp(i, 0, total());
  el.scrub.value = cur;
  renderPreview();
}
function stopPlay() {
  clearTimeout(playTimer);
  playTimer = null;
  el['btn-play'].textContent = '▶ 구간 재생';
}
function togglePlay() {
  if (playTimer) return stopPlay();
  if (!parsed) return;
  el['btn-play'].textContent = '⏸ 정지';
  const { s, e } = range();
  let i = cur >= s - 1 && cur < e ? cur : s - 1;
  const tick = () => {
    const { s: s2, e: e2 } = range();
    if (i < s2 - 1 || i > e2) i = s2 - 1;
    setCur(i);
    const d = currentDelays()[i - (s2 - 1)] ?? 800;
    i = i >= e2 ? s2 - 1 : i + 1;
    playTimer = setTimeout(tick, d);
  };
  tick();
}

// ------------------------------------------------------------ 수 목록
function buildMoves() {
  el.moves.innerHTML = '';
  parsed.states.forEach((st, k) => {
    if (k === 0) return;
    if (k % 2 === 1) {
      const no = document.createElement('span');
      no.className = 'no';
      no.textContent = `${(k + 1) / 2}.`;
      el.moves.append(no);
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.ply = k;
    b.textContent = st.san + (st.glyph ?? '');
    el.moves.append(b);
  });
}
function updateMovesHighlight() {
  const { s, e } = range();
  for (const b of el.moves.querySelectorAll('button')) {
    const p = +b.dataset.ply;
    b.classList.toggle('inrange', p >= s && p <= e);
    b.classList.toggle('cur', p === cur);
    if (p === cur) {
      const top = b.offsetTop - el.moves.offsetTop;
      if (top < el.moves.scrollTop || top > el.moves.scrollTop + el.moves.clientHeight - 24) {
        el.moves.scrollTop = top - el.moves.clientHeight / 2;
      }
    }
  }
}

// ------------------------------------------------------------ PGN 파싱
function onPgnChange() {
  stopPlay();
  const text = el.pgn.value.trim();
  const status = el['pgn-status'];
  if (!text) {
    parsed = null; status.textContent = ''; status.className = 'status';
    el['btn-make'].disabled = true;
    return;
  }
  try {
    const p = parsePgn(text);
    if (p.states.length < 2) throw new Error('수를 찾을 수 없습니다.');
    parsed = p;
    const t = total();
    status.className = 'status';
    status.textContent = `${t}수 읽음` + (p.hasEval ? ' · eval 포함' : '') +
      (p.headers.White ? ` · ${p.headers.White} vs ${p.headers.Black ?? '?'}` : '');
    el.start.max = el.end.max = t;
    el.start.value = 1;
    el.end.value = t;
    el.scrub.max = t;
    el['btn-make'].disabled = false;
    buildMoves();
    setCur(0);
  } catch (err) {
    parsed = null;
    status.className = 'status err';
    status.textContent = err.message;
    el['btn-make'].disabled = true;
  }
}
let pgnTimer;
el.pgn.addEventListener('input', () => { clearTimeout(pgnTimer); pgnTimer = setTimeout(onPgnChange, 250); });
document.querySelectorAll('[data-sample]').forEach((b) =>
  b.addEventListener('click', () => { el.pgn.value = SAMPLES[b.dataset.sample]; onPgnChange(); }));

// ------------------------------------------------------------ 컨트롤
el.moves.addEventListener('click', (ev) => {
  const b = ev.target.closest('button');
  if (b) { stopPlay(); setCur(+b.dataset.ply); }
});
el['btn-set-glyph'].addEventListener('click', () => {
  if (!parsed || cur === 0) return;
  parsed.states[cur].glyph = el['glyph-select'].value || null;
  buildMoves();
  renderPreview();
});
el.scrub.addEventListener('input', () => { stopPlay(); setCur(+el.scrub.value); });
el['btn-prev'].addEventListener('click', () => { stopPlay(); setCur(cur - 1); });
el['btn-next'].addEventListener('click', () => { stopPlay(); setCur(cur + 1); });
el['btn-play'].addEventListener('click', togglePlay);

el['btn-set-start'].addEventListener('click', () => {
  if (!parsed) return;
  el.start.value = Math.max(cur, 1);
  if (int(el.end.value, 1) < +el.start.value) el.end.value = el.start.value;
  renderPreview();
});
el['btn-set-end'].addEventListener('click', () => {
  if (!parsed) return;
  el.end.value = Math.max(cur, 1);
  if (int(el.start.value, 1) > +el.end.value) el.start.value = el.end.value;
  renderPreview();
});
for (const id of ['start', 'end', 'delay', 'first-delay', 'end-delay']) {
  el[id].addEventListener('input', () => parsed && renderPreview());
  if (id.includes('delay')) {
    el[id].min = '100';
    el[id].step = '100';
    el[id].addEventListener('change', () => {
      el[id].value = Math.max(100, Math.round(int(el[id].value, 100) / 100) * 100);
      parsed && renderPreview();
    });
  }
}
for (const id of ['size', 'orientation', 'eval-bar', 'show-glyph', 'show-coords']) {
  el[id].addEventListener('input', () => parsed && renderPreview());
}

// ------------------------------------------------------------ 구간별 속도 UI
function renderSegments() {
  el.segments.innerHTML = '';
  segments.forEach((seg, idx) => {
    const row = document.createElement('div');
    row.className = 'seg';
    const mk = (key) => {
      const i = document.createElement('input');
      i.type = 'number'; i.min = key === 'ms' ? 100 : 1; i.value = seg[key];
      i.step = key === 'ms' ? 100 : 1;
      i.addEventListener('input', () => { seg[key] = int(i.value, seg[key]); parsed && renderPreview(); });
      if (key === 'ms') i.addEventListener('change', () => {
        seg.ms = Math.max(100, Math.round(int(i.value, 100) / 100) * 100);
        i.value = seg.ms;
        parsed && renderPreview();
      });
      return i;
    };
    const tilde = document.createElement('span'); tilde.textContent = '~';
    const unit = document.createElement('span'); unit.textContent = 'ms';
    const ms = document.createElement('div'); ms.style.cssText = 'display:flex;gap:4px;align-items:center';
    ms.append(mk('ms'), unit);
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'ghost x'; del.textContent = '✕'; del.title = '삭제';
    del.addEventListener('click', () => { segments.splice(idx, 1); renderSegments(); parsed && renderPreview(); });
    row.append(mk('from'), tilde, mk('to'), ms, del);
    el.segments.append(row);
  });
}
el['btn-add-seg'].addEventListener('click', () => {
  const { s, e } = parsed ? range() : { s: 1, e: 10 };
  const from = parsed && cur >= s ? cur : s;
  segments.push({ from, to: Math.max(from, e), ms: 400 });
  renderSegments();
  parsed && renderPreview();
});

// ------------------------------------------------------------ 글리프 이미지 UI
function buildGlyphCells() {
  for (const g of GLYPH_LIST) {
    const cell = document.createElement('div');
    cell.className = 'gcell';
    const badge = document.createElement('div');
    badge.className = 'badge';
    const resetBadge = () => {
      badge.style.backgroundImage = '';
      badge.style.background = GLYPH_COLOR[g];
      badge.textContent = g;
    };
    resetBadge();
    const label = document.createElement('label');
    label.textContent = '이미지';
    const file = document.createElement('input');
    file.type = 'file'; file.accept = 'image/*';
    label.append(file);
    const clear = document.createElement('button');
    clear.type = 'button'; clear.className = 'ghost'; clear.textContent = '✕'; clear.hidden = true;
    file.addEventListener('change', () => {
      const f = file.files[0];
      if (!f) return;
      const url = URL.createObjectURL(f);
      const img = new Image();
      img.onload = () => {
        glyphImages[g] = img;
        badge.textContent = '';
        badge.style.background = `center / cover url(${url})`;
        clear.hidden = false;
        parsed && renderPreview();
      };
      img.onerror = () => alert('이미지를 읽을 수 없습니다.');
      img.src = url;
    });
    clear.addEventListener('click', () => {
      delete glyphImages[g]; file.value = ''; resetBadge(); clear.hidden = true;
      parsed && renderPreview();
    });
    cell.append(badge, label, clear);
    el['glyph-images'].append(cell);
  }
}

// ------------------------------------------------------------ GIF 생성
el['btn-make'].addEventListener('click', async () => {
  if (!parsed) return;
  stopPlay();
  const { s, e } = range();
  const o = opts();
  const { w, h } = canvasSize(o.size, o.showBar);
  const frames = parsed.states.slice(s - 1, e + 1);
  const delays = currentDelays();
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });

  el['btn-make'].disabled = true;
  el.progress.hidden = false; el.progress.value = 0;
  el['make-status'].textContent = '생성 중…';
  const t0 = performance.now();
  try {
    const bytes = await encodeGif({
      ctx, width: w, height: h, count: frames.length, delays,
      draw: (i) => drawFrame(ctx, frames[i], o, { pieces, glyphImages }),
      onProgress: (p) => { el.progress.value = p; },
    });
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    resultUrl = URL.createObjectURL(new Blob([bytes], { type: 'image/gif' }));
    el['result-img'].src = resultUrl;
    el.download.href = resultUrl;
    const { White: wn, Black: bn } = parsed.headers;
    el.download.download = (wn && bn ? `${wn}-vs-${bn}` : 'chess').replace(/[^\w가-힣-]+/g, '_') + '.gif';
    el.result.hidden = false;
    el['make-status'].textContent =
      `${frames.length}프레임 · ${w}×${h} · ${(bytes.length / 1024).toFixed(0)}KB · ${((performance.now() - t0) / 1000).toFixed(1)}초`;
  } catch (err) {
    console.error(err);
    el['make-status'].textContent = `실패: ${err.message}`;
  } finally {
    el.progress.hidden = true;
    el['btn-make'].disabled = false;
  }
});

// ------------------------------------------------------------ 초기화
async function init() {
  await Promise.all(Object.entries(PIECE_SVG).map(([k, svg]) => new Promise((res, rej) => {
    const img = new Image();
    img.onload = res; img.onerror = rej;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    pieces[k] = img;
  })));
  buildGlyphCells();
  renderSegments();
  el['btn-make'].disabled = true;
  el.pgn.value = SAMPLES.annotated;
  onPgnChange();
}
init();
