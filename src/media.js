import { drawFrame } from './render.js';

const canvas = (width, height) => Object.assign(document.createElement('canvas'), { width, height });

const gifWord = (bytes, at) => bytes[at] | (bytes[at + 1] << 8);

// Count image blocks and bound the logical screen before gifuct allocates frame objects.
export function inspectGif(buffer, maxFrames = 1000) {
  const bytes = new Uint8Array(buffer);
  const fail = () => { throw new Error('손상됐거나 너무 복잡한 GIF예요. 1,000장면 이하의 다른 파일을 골라 주세요.'); };
  if (bytes.length < 14 || !/^GIF8[79]a$/.test(String.fromCharCode(...bytes.subarray(0, 6)))) fail();
  const width = gifWord(bytes, 6), height = gifWord(bytes, 8), screenFlags = bytes[10];
  if (!width || !height || width * height > 6000000) fail();
  let offset = 13;
  if (screenFlags & 0x80) offset += 3 * (1 << ((screenFlags & 7) + 1));
  const skipBlocks = () => {
    while (offset < bytes.length) {
      const size = bytes[offset++];
      if (size === 0) return;
      if (offset + size > bytes.length) fail();
      offset += size;
    }
    fail();
  };
  if (offset > bytes.length) fail();
  let frames = 0, ended = false;
  while (offset < bytes.length) {
    const marker = bytes[offset++];
    if (marker === 0x3b) { ended = true; break; }
    if (marker === 0x21) {
      if (offset >= bytes.length) fail();
      offset++; // extension label; its payload consists of length-prefixed sub-blocks
      skipBlocks();
    } else if (marker === 0x2c) {
      if (++frames > maxFrames || offset + 9 > bytes.length) fail();
      const left = gifWord(bytes, offset), top = gifWord(bytes, offset + 2);
      const frameWidth = gifWord(bytes, offset + 4), frameHeight = gifWord(bytes, offset + 6);
      const flags = bytes[offset + 8];
      offset += 9;
      if (!frameWidth || !frameHeight || left + frameWidth > width || top + frameHeight > height || frameWidth * frameHeight > 6000000) fail();
      if (flags & 0x80) offset += 3 * (1 << ((flags & 7) + 1));
      if (offset >= bytes.length) fail();
      offset++; // LZW minimum code size
      skipBlocks();
    } else fail();
  }
  if (!ended || frames < 1) fail();
  return { width, height, frames };
}

// Keep fully composited frames, including transparent partial updates and GIF disposal.
export async function loadMedia(file) {
  if (file.size > 20 * 1024 * 1024) throw new Error('20MB 이하의 이미지를 골라 주세요.');
  const signature = await file.slice(0, 6).text();
  if (!/^GIF8[79]a/.test(signature)) {
    const image = new Image();
    const url = URL.createObjectURL(file);
    try {
      image.src = url;
      await image.decode();
      const width = image.naturalWidth, height = image.naturalHeight;
      if (!width || !height || width > 10000 || height > 10000 || width * height > 16000000) throw new Error();
      return { width, height, frames: [{ image }], duration: 0 };
    } catch { throw new Error('이미지를 읽을 수 없어요. 가로·세로 각각 10,000px, 전체 1,600만 픽셀 이하 파일을 골라 주세요.'); }
    finally { URL.revokeObjectURL(url); }
  }
  const { parseGIF, decompressFrame } = await import('gifuct-js');
  const buffer = await file.arrayBuffer();
  let inspected, gif;
  try {
    inspected = inspectGif(buffer);
    gif = parseGIF(buffer);
  }
  catch { throw new Error('GIF 파일이 손상됐거나 형식이 올바르지 않아요. 다른 파일을 골라 주세요.'); }
  const { width, height } = gif.lsd;
  const updates = gif.frames.filter(f => f.image);
  if (width !== inspected.width || height !== inspected.height || updates.length !== inspected.frames) throw new Error('GIF 장면 정보가 올바르지 않아요. 다른 파일을 골라 주세요.');
  const scale = Math.min(1, Math.sqrt(20000000 / (width * height * updates.length)));
  const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
  const stage = canvas(width, height).getContext('2d', { willReadFrequently: true });
  const patch = canvas(1, 1);
  const frames = [];
  let duration = 0;
  for (const update of updates) {
    const { left, top, width: pw, height: ph } = update.image.descriptor ?? {};
    if (![left, top, pw, ph].every(Number.isSafeInteger) || left < 0 || top < 0 || pw < 1 || ph < 1 || pw + left > width || ph + top > height || pw * ph > 6000000) throw new Error('GIF 크기 정보가 올바르지 않아요. 다른 파일을 골라 주세요.');
    let frame;
    try { frame = decompressFrame(update, gif.gct, true); }
    catch { throw new Error('GIF 장면을 해석하지 못했어요. 손상되지 않은 다른 파일을 골라 주세요.'); }
    if (!frame.patch || frame.patch.length !== pw * ph * 4) throw new Error('GIF 장면 데이터가 올바르지 않아요.');
    const previous = frame.disposalType === 3 ? stage.getImageData(left, top, pw, ph) : null;
    patch.width = pw; patch.height = ph;
    patch.getContext('2d').putImageData(new ImageData(frame.patch, pw, ph), 0, 0);
    stage.drawImage(patch, left, top);
    const image = canvas(w, h);
    image.getContext('2d').drawImage(stage.canvas, 0, 0, w, h);
    duration += Math.max(20, frame.delay || 100);
    frames.push({ image, end: duration });
    if (previous) stage.putImageData(previous, left, top);
    if (frame.disposalType === 2) stage.clearRect(left, top, pw, ph);
    if (frames.length % 4 === 0) await new Promise(r => setTimeout(r, 0));
  }
  return { width, height, frames, duration };
}

// Time is relative to the start of the exported range. A layer spans moves;
// a custom move badge starts at the instant its move appears.
export function sceneAt(state, options, assets, starts, elapsed) {
  let next = Infinity;
  function frameAt(media, time) {
    if (!media || media.frames.length === 1) return media?.frames[0].image;
    const t = time % media.duration;
    let lo = 0, hi = media.frames.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (media.frames[mid].end <= t) lo = mid + 1;
      else hi = mid;
    }
    const frame = media.frames[Math.min(lo, media.frames.length - 1)];
    next = Math.min(next, frame.end - t);
    return frame.image;
  }
  const glyph = options.showGlyph && state.glyph ? frameAt(assets.glyphImages[state.glyph], elapsed) : null;
  const items = [];
  for (const layer of assets.layers) {
    if (state.ply < layer.from || state.ply > layer.to) continue;
    const time = elapsed + (starts[state.ply] ?? 0) - (starts[layer.from] ?? 0);
    items.push({ layer, image: frameAt(layer.media, Math.max(0, time)) });
  }
  return { state, glyph, items, next };
}

export function frameStarts(first, delays) {
  const starts = [];
  let time = 0;
  delays.forEach((delay, i) => { starts[first + i] = time; time += delay; });
  return starts;
}

export function timeline(states, options, assets, delays, maxFrames = 12000) {
  const starts = frameStarts(states[0].ply, delays);
  const frames = [];
  states.forEach((state, i) => {
    for (let elapsed = 0; elapsed < delays[i];) {
      const scene = sceneAt(state, options, assets, starts, elapsed);
      const remaining = delays[i] - elapsed;
      let duration = Math.min(remaining, Math.max(20, scene.next));
      if (remaining - duration < 20) duration = remaining;
      frames.push({ ...scene, time: starts[state.ply] + elapsed, duration });
      elapsed += duration;
      if (frames.length > maxFrames) throw new Error('움직이는 이미지나 긴 구간으로 장면이 너무 많아졌어요. 구간을 줄이거나 움직이는 이미지를 제거해 주세요.');
    }
  });
  return frames;
}

function drawLayer(ctx, item, width, height) {
  const { layer, image } = item;
  let w, h, lines, fontSize;
  if (image) {
    const ratio = layer.media.width / layer.media.height;
    w = Math.min(width * layer.scale / 100, height * ratio);
    h = w / ratio;
  } else {
    lines = layer.text.split('\n');
    fontSize = height * layer.scale / 100;
    const setFont = () => { ctx.font = `bold ${fontSize}px Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif`; };
    setFont();
    const measure = () => Math.max(0, ...lines.map(line => ctx.measureText(line).width)) + fontSize;
    fontSize *= Math.min(1, width / measure(), height / (fontSize * (lines.length * 1.35 + .4)));
    setFont();
    w = Math.min(width, measure());
    h = fontSize * (lines.length * 1.35 + .4);
  }
  const x = (width - w) * layer.x / 100, y = (height - h) * layer.y / 100;
  if (image) ctx.drawImage(image, x, y, w, h);
  else if (layer.text.trim()) {
    if (layer.background) {
      ctx.fillStyle = 'rgba(14,18,16,.82)';
      ctx.beginPath(); ctx.roundRect(x, y, w, h, fontSize * .25); ctx.fill();
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = layer.color;
    ctx.lineWidth = fontSize * .11; ctx.lineJoin = 'round'; ctx.strokeStyle = '#111b';
    lines.forEach((line, i) => {
      const cy = y + fontSize * (.92 + i * 1.35);
      if (!layer.background) ctx.strokeText(line, x + w / 2, cy);
      ctx.fillText(line, x + w / 2, cy);
    });
  }
  return { layer, x, y, w, h };
}

export function paint(ctx, scene, options, pieces) {
  const { state, glyph, items } = scene;
  drawFrame(ctx, state, options, { pieces, glyphImages: { [state.glyph]: glyph } });
  ctx.save();
  const boxes = items.map(item => drawLayer(ctx, item, ctx.canvas.width, ctx.canvas.height));
  ctx.restore();
  return boxes;
}
