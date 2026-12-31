import { parsePgn } from './pgn.js';
import { canvasSize, GLYPH_LIST, GLYPH_COLOR, THEMES } from './render.js';
import { frameStarts, loadMedia, paint, sceneAt, timeline } from './media.js';
import { layerEditor } from './layers.js';
import { analyze } from './engine.js';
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
let elapsed = 0;
let resultUrl = null;
let cancelAnalysis = null;
let exporting = false;
let validPositionKey = '';

const int = (v, d) => (Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : d);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ------------------------------------------------------------ 옵션 / 구간
function opts() {
  const mode = el['eval-bar'].value;
  return {
    light: $('light').value, dark: $('dark').value,
    size: clamp(int(el.size.value, 480), 200, 900),
    orientation: el.orientation.value,
    showBar: mode === 'on' || (mode === 'auto' && (parsed?.hasEval || parsed?.analyzed)),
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
  return computeDelays(plies, segments, msValue(el.delay), msValue(el['first-delay']), msValue(el['end-delay']));
}
const msValue = input => clamp(Math.round(Number(input.value) / 100) * 100, 100, 655300);

function openTool(id) {
  for (const button of document.querySelectorAll('[data-panel]')) {
    const active = button.dataset.panel === id;
    button.setAttribute('aria-pressed', active);
    $(button.dataset.panel).hidden = !active;
  }
}
for (const button of document.querySelectorAll('[data-panel]')) {
  button.onclick = () => openTool(button.dataset.panel);
}
function refreshTheme() {
  THEMES.forEach(([,light,dark], i) => {
    $('themes').children[i].setAttribute('aria-pressed', light === $('light').value && dark === $('dark').value);
  });
  renderPreview();
}
for (const [name, light, dark] of THEMES) {
  const button = document.createElement('button');
  button.style.setProperty('--light', light);
  button.style.setProperty('--dark', dark);
  button.append(document.createElement('span'), name);
  button.onclick = () => {
    $('light').value = light; $('dark').value = dark;
    refreshTheme();
  };
  $('themes').append(button);
}
$('light').oninput = $('dark').oninput = refreshTheme;
refreshTheme();

function updateControls() {
  const busy = !!cancelAnalysis || exporting;
  for (const id of ['analyze-one', 'analyze-range', 'btn-make']) $(id).disabled = !parsed || busy;
  $('reset-engine').disabled = busy || !parsed?.analyzed;
  $('engine-stop').hidden = $('engine-progress').hidden = !cancelAnalysis;
  $('depth').disabled = busy;
  for (const id of ['add-text', 'add-image']) $(id).disabled = !parsed || exporting;
}
function startAnalysis(all) {
  if (!parsed || cancelAnalysis || exporting) return;
  stopPlay();
  const {s, e} = range();
  const states = all ? parsed.states.slice(s - 1, e + 1) : [parsed.states[cur]];
  const status = $('engine-status');
  $('engine-progress').value = 0;
  status.textContent = '이 기기에서 엔진을 준비하고 있어요…';
  try {
    cancelAnalysis = analyze(states, Number($('depth').value), (state, score, best, count) => {
      if (!state.analysis) state.originalEval = state.eval;
      state.analysis = { best, depth: $('depth').value };
      state.eval = score;
      parsed.analyzed = true;
      $('engine-progress').value = count / states.length;
      status.textContent = `분석 중 · ${count} / ${states.length}장면`;
      renderPreview();
    }, (message, count) => {
      cancelAnalysis = null;
      status.textContent = `${message} · ${count} / ${states.length}장면`;
      updateControls();
    });
  } catch { status.textContent = '이 브라우저에서 엔진을 시작하지 못했어요.'; }
  updateControls();
}
$('analyze-one').onclick = () => startAnalysis(false);
$('analyze-range').onclick = () => startAnalysis(true);
$('engine-stop').onclick = () => cancelAnalysis?.();
$('reset-engine').onclick = () => {
  for (const state of parsed.states) {
    if (state.analysis) state.eval = state.originalEval;
    delete state.analysis;
  }
  parsed.analyzed = false;
  $('engine-status').textContent = '기보의 평가로 되돌렸어요.';
  updateControls();
  renderPreview();
};

// ------------------------------------------------------------ 미리보기
const pctx = el.preview.getContext('2d');
const editor = layerEditor({ current: () => cur, total, seek: setCur, stop: stopPlay,
  repaint: renderPreview, showTools: () => openTool('layer-tools'), board: el.preview });
const assets = { glyphImages, layers: editor.layers };
function paintPreview(o, starts) {
  const scene = sceneAt(parsed.states[cur], o, assets, starts, elapsed);
  editor.setBoxes(paint(pctx, scene, o, pieces));
  return scene.next;
}
function renderPreview() {
  if (!parsed) return;
  const o = opts();
  const { w, h } = canvasSize(o.size, o.showBar);
  if (el.preview.width !== w || el.preview.height !== h) {
    el.preview.width = w; el.preview.height = h;
  }
  paintPreview(o, frameStarts(range().s - 1, currentDelays()));
  updateInfo();
  updateMovesHighlight();
}
function updateInfo() {
  const { s, e } = range();
  const st = parsed.states[cur];
  const frames = e - s + 2;
  const sec = currentDelays().reduce((a, b) => a + b, 0) / 1000;
  const ev = st.eval ? ('mate' in st.eval ? `#${st.eval.mate}` : `${st.eval.cp > 0 ? '+' : ''}${(st.eval.cp / 100).toFixed(2)}`) : '';
  const position = st.ply ? `${st.ply}/${total()}수 · ${st.san}${st.glyph ?? ''}` : '시작 위치';
  $('position').textContent = position + (ev ? ` · ${ev}` : '');
  $('engine-position').textContent = position + (st.analysis ? ` · 깊이 ${st.analysis.depth}` : '');
  $('score').textContent = ev || '평가 없음';
  $('best').textContent = st.analysis ? (st.analysis.best || '종료') : '분석 전';
  el['glyph-select'].value = st.glyph ?? '';
  el['glyph-select'].disabled = el['btn-set-glyph'].disabled = !cur;
  el['frame-info'].textContent =
    `구간 ${s}~${e} · ${frames}장면 · ${sec.toFixed(1)}초`;
}
function setCur(i) {
  elapsed = 0;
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
  setCur(cur >= s - 1 && cur < e ? cur : s - 1);
  let since = performance.now();
  const tick = () => {
    const { s, e } = range();
    const delays = currentDelays();
    const now = performance.now();
    elapsed = Math.floor(now - since);
    if (cur < s - 1 || cur > e || elapsed >= delays[cur - s + 1]) {
      since = now;
      setCur(cur < s - 1 || cur >= e ? s - 1 : cur + 1);
    }
    const next = paintPreview(opts(), frameStarts(s - 1, delays));
    playTimer = setTimeout(tick, Math.min(next, delays[cur - s + 1] - elapsed));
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
      const top = b.offsetTop;
      if (top < el.moves.scrollTop || top > el.moves.scrollTop + el.moves.clientHeight - 24) {
        el.moves.scrollTop = top - el.moves.clientHeight / 2;
      }
    }
  }
}

// ------------------------------------------------------------ PGN 파싱
function onPgnChange() {
  clearTimeout(pgnTimer);
  stopPlay();
  cancelAnalysis?.();
  $('engine-status').textContent = '';
  const text = el.pgn.value.trim();
  const status = el['pgn-status'];
  if (!text) {
    parsed = null; status.textContent = ''; status.className = 'status';
    resetPreview();
    return;
  }
  try {
    const p = parsePgn(text);
    if (p.states.length < 2) throw new Error('수를 찾을 수 없습니다.');
    const positionKey = p.states.map(state => state.fen).join('\n');
    const sameOpening = validPositionKey && (validPositionKey === positionKey ||
      validPositionKey.startsWith(positionKey + '\n') || positionKey.startsWith(validPositionKey + '\n'));
    if (validPositionKey && !sameOpening) editor.reset();
    if (!sameOpening || positionKey.length > validPositionKey.length) validPositionKey = positionKey;
    parsed = p;
    const t = total();
    status.className = 'status';
    status.textContent = `${t}수` + (p.hasEval ? ' · 평가 포함' : '') +
      (p.headers.White ? ` · ${p.headers.White} vs ${p.headers.Black ?? '?'}` : '');
    el.start.max = el.end.max = t;
    el.start.value = 1;
    el.end.value = t;
    el.scrub.max = t;
    updateControls();
    buildMoves();
    setCur(0);
  } catch (err) {
    parsed = null;
    status.className = 'status err';
    status.textContent = err.message;
    resetPreview();
  }
}
function resetPreview() {
  el.moves.replaceChildren();
  pctx.clearRect(0, 0, el.preview.width, el.preview.height);
  $('position').textContent = $('score').textContent = $('best').textContent = '';
  $('engine-position').textContent = '현재 장면';
  $('frame-info').textContent = 'PGN 기보를 입력해 주세요.';
  $('glyph-select').disabled = $('btn-set-glyph').disabled = true;
  updateControls();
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
  stopPlay();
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
    el[id].addEventListener('change', () => {
      el[id].value = msValue(el[id]);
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
      i.setAttribute('aria-label', { from: '구간 시작', to: '구간 끝', ms: '구간 속도 (ms)' }[key]);
      i.addEventListener('input', () => { seg[key] = key === 'ms' ? msValue(i) : int(i.value, seg[key]); parsed && renderPreview(); });
      if (key === 'ms') i.addEventListener('change', () => {
        seg.ms = msValue(i);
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
    let thumbnail;
    const resetBadge = () => {
      if (thumbnail) URL.revokeObjectURL(thumbnail);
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
    file.setAttribute('aria-label', `${g} 기호 이미지`);
    clear.setAttribute('aria-label', `${g} 기본 기호 복원`);
    file.addEventListener('change', async () => {
      const f = file.files[0];
      if (!f) return;
      file.disabled = true;
      $('glyph-error').textContent = '';
      try {
        glyphImages[g] = await loadMedia(f);
        resetBadge();
        thumbnail = URL.createObjectURL(f);
        badge.textContent = '';
        badge.style.background = `center / cover url(${thumbnail})`;
        clear.hidden = false;
        parsed && renderPreview();
      } catch (error) { $('glyph-error').textContent = error.message; }
      finally { file.disabled = false; file.value = ''; }
    });
    clear.addEventListener('click', () => {
      delete glyphImages[g]; file.value = ''; resetBadge(); clear.hidden = true;
      parsed && renderPreview();
    });
    cell.append(badge, label, clear);
    el['glyph-images'].append(cell);
  }
}

// ------------------------------------------------------------ 내보내기
$('format').onchange = () => {
  el['btn-make'].textContent = $('format').value === 'gif' ? 'GIF 생성' : '동영상 생성';
};
el['btn-make'].addEventListener('click', async () => {
  if (!parsed || exporting || cancelAnalysis) return;
  stopPlay();
  const format = $('format').value;
  const isGif = format === 'gif';
  const controller = new AbortController();
  $('cancel-make').onclick = () => controller.abort();
  const { s, e } = range();
  const o = opts();
  const { w, h } = canvasSize(o.size, o.showBar);
  const states = parsed.states.slice(s - 1, e + 1);
  const delays = currentDelays();
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });

  exporting = true;
  updateControls();
  for (const panel of ['pgn-panel', 'preview-panel', 'options-panel']) $(panel).inert = true;
  $('format').disabled = true;
  $('cancel-make').hidden = false;
  $('result-video').pause();
  el.result.hidden = true;
  el.progress.hidden = false; el.progress.value = 0;
  el['make-status'].textContent = '생성 중…';
  try {
    const gifFrameCap = Math.min(1500, Math.floor(100_000_000 / (w * h)));
    const frames = timeline(states, o, assets, delays, isGif ? gifFrameCap : 12000);
    const draw = i => {
      controller.signal.throwIfAborted();
      paint(ctx, frames[i], o, pieces);
    };
    const onProgress = p => { el.progress.value = p; };
    let blob;
    if (isGif) {
      const bytes = await encodeGif({ ctx, width: w, height: h, count: frames.length,
        delays: frames.map(frame => frame.duration), draw, onProgress, signal: controller.signal });
      blob = new Blob([bytes], { type: 'image/gif' });
    } else {
      const { encodeVideo } = await import('./video.js');
      blob = await encodeVideo({ format, canvas: cv, frames, draw, onProgress, signal: controller.signal });
    }
    controller.signal.throwIfAborted();
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    resultUrl = URL.createObjectURL(blob);
    el['result-img'].hidden = !isGif;
    $('result-video').hidden = isGif;
    $(isGif ? 'result-img' : 'result-video').src = resultUrl;
    if (!isGif) $('result-video').load();
    el.download.href = resultUrl;
    el.download.textContent = `${format === 'webm' ? 'WebM' : format.toUpperCase()} 다운로드`;
    const { White: wn, Black: bn } = parsed.headers;
    el.download.download = (wn && bn ? `${wn}-vs-${bn}` : 'chess').replace(/[^\w가-힣-]+/g, '_') + '.' + format;
    el.result.hidden = false;
    const duration = delays.reduce((n, d) => n + d, 0) / 1000;
    el['make-status'].textContent = `${states.length}장면 · ${duration.toFixed(1)}초 · ${isGif ? w : w+w%2}×${isGif ? h : h+h%2} · ${Math.ceil(blob.size/1024)}KB`;
  } catch (err) {
    el['make-status'].textContent = controller.signal.aborted ? '생성을 중단했어요.' : `생성 실패: ${err.message}`;
  } finally {
    exporting = false;
    for (const panel of ['pgn-panel', 'preview-panel', 'options-panel']) $(panel).inert = false;
    $('format').disabled = false;
    $('cancel-make').hidden = true;
    el.progress.hidden = true;
    updateControls();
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
