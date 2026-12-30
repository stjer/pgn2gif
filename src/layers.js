import { loadMedia } from './media.js';

const $ = id => document.getElementById(id);
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

export function layerEditor({ current, total, seek, stop, repaint, showTools, board }) {
  const layers = [];
  const status = $('layer-status');
  let active, boxes = [], drag, revision = 0;

  function list() {
    $('layer-list').replaceChildren();
    for (const layer of [...layers].reverse()) {
      const button = document.createElement('button');
      const title = document.createElement('span');
      title.textContent = layer.media ? layer.name : (layer.text.trim() || '빈 자막');
      const range = document.createElement('small');
      range.textContent = layer.from === layer.to ? `${layer.from}수` : `${layer.from}~${layer.to}수`;
      button.append(title, range);
      button.setAttribute('aria-pressed', layer === active);
      button.onclick = () => {
        stop();
        if (current() < layer.from || current() > layer.to) seek(layer.from);
        select(layer);
      };
      $('layer-list').append(button);
    }
  }
  function position() {
    $('layer-x').value = Math.round(active.x);
    $('layer-y').value = Math.round(active.y);
  }
  function select(layer) {
    active = layer;
    list();
    $('layer-edit').hidden = !layer;
    if (!layer) return;
    $('caption-wrap').hidden = $('text-style').hidden = !!layer.media;
    $('caption').value = layer.text ?? '';
    $('text-color').value = layer.color ?? '#ffffff';
    $('text-bg').checked = !!layer.background;
    $('layer-from').max = $('layer-to').max = total();
    $('layer-from').value = layer.from;
    $('layer-to').value = layer.to;
    $('layer-scale').min = layer.media ? 5 : 2;
    $('layer-scale').max = layer.media ? 100 : 18;
    $('layer-scale').value = layer.scale;
    $('scale-label').textContent = `${layer.media ? '이미지 너비' : '글자 크기'} · ${layer.scale}%`;
    position();
  }
  function add(data, ply) {
    const layer = { from: ply, to: ply, x: 50, ...data };
    layers.push(layer);
    status.textContent = '';
    select(layer);
    seek(ply);
  }
  $('add-text').onclick = () => {
    stop();
    add({ text: '자막을 입력하세요', color: '#ffffff', background: true, y: 94, scale: 6 }, current());
    $('caption').focus(); $('caption').select();
  };
  $('add-image').onclick = () => { stop(); $('layer-file').click(); };
  $('layer-file').onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = '';
    const ply = current(), version = revision;
    status.className = ''; status.textContent = '이미지를 읽고 있어요…';
    try {
      const media = await loadMedia(file);
      if (version === revision) {
        stop();
        add({ name: file.name, media, y: 50, scale: 30 }, ply);
      }
    } catch (error) {
      if (version !== revision) return;
      status.className = 'err'; status.textContent = error.message;
    }
  };
  $('caption').oninput = e => { active.text = e.target.value; list(); repaint(); };
  $('text-color').oninput = e => { active.color = e.target.value; repaint(); };
  $('text-bg').onchange = e => { active.background = e.target.checked; repaint(); };
  $('layer-scale').oninput = e => {
    active.scale = +e.target.value;
    $('scale-label').textContent = `${active.media ? '이미지 너비' : '글자 크기'} · ${active.scale}%`;
    repaint();
  };
  for (const key of ['x', 'y']) {
    const field = $('layer-' + key);
    field.oninput = () => { active[key] = clamp(+field.value, 0, 100); repaint(); };
    field.onchange = position;
  }
  for (const key of ['from', 'to']) {
    $('layer-' + key).onchange = event => {
      stop();
      active[key] = clamp(Math.round(+event.target.value), 0, total());
      if (active.from > active.to) active.from = active.to = active[key];
      select(active);
      seek(clamp(current(), active.from, active.to));
    };
  }
  function span(to) {
    stop();
    active.from = current(); active.to = to;
    select(active); repaint();
  }
  $('layer-current').onclick = () => span(current());
  $('layer-rest').onclick = () => span(total());
  $('layer-delete').onclick = () => {
    if (!window.confirm('이 장면의 자막이나 이미지를 삭제할까요?')) return;
    layers.splice(layers.indexOf(active), 1);
    select(null); repaint();
  };
  $('layer-front').onclick = () => {
    layers.splice(layers.indexOf(active), 1);
    layers.push(active); list(); repaint();
  };

  function point(event) {
    const rect = board.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * board.width / rect.width,
      y: (event.clientY - rect.top) * board.height / rect.height };
  }
  board.onpointerdown = event => {
    if (event.button !== 0 || drag) return;
    const p = point(event);
    const hit = [...boxes].reverse().find(b => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h);
    if (!hit) return;
    stop(); showTools(); select(hit.layer);
    board.setPointerCapture(event.pointerId);
    drag = { ...hit, start: p, id: event.pointerId };
  };
  board.onpointermove = event => {
    if (!drag || drag.id !== event.pointerId) return;
    const p = point(event);
    active.x = clamp(100 * (drag.x + p.x - drag.start.x) / Math.max(1, board.width - drag.w), 0, 100);
    active.y = clamp(100 * (drag.y + p.y - drag.start.y) / Math.max(1, board.height - drag.h), 0, 100);
    position(); repaint();
  };
  board.onlostpointercapture = () => { drag = null; };
  return {
    layers,
    setBoxes(value) { boxes = value; board.classList.toggle('editing', !!boxes.length); },
    reset() {
      revision++;
      layers.length = 0; drag = null;
      this.setBoxes([]); select(null); status.textContent = '';
    },
  };
}
