import * as gifenc from 'gifenc';

// Vite(ESM)와 Node(CJS) 양쪽에서 동작하도록
const { GIFEncoder, quantize, applyPalette } = gifenc.GIFEncoder ? gifenc : gifenc.default;

/**
 * 프레임별 256색 팔레트로 GIF 인코딩.
 * draw(i): ctx에 i번째 프레임을 그린다. delays[i]: ms.
 */
export async function encodeGif({ ctx, width, height, count, draw, delays, onProgress }) {
  const gif = GIFEncoder();
  for (let i = 0; i < count; i++) {
    draw(i);
    const { data } = ctx.getImageData(0, 0, width, height);
    const palette = quantize(data, 256, { format: 'rgb565' });
    const index = applyPalette(data, palette, 'rgb565');
    gif.writeFrame(index, width, height, { palette, delay: delays[i] });
    onProgress?.((i + 1) / count);
    await new Promise((r) => setTimeout(r, 0)); // UI 갱신 양보
  }
  gif.finish();
  return gif.bytes();
}

/** 구간별 delay 계산 */
export function computeDelays(plies, segments, def, firstDelay, endDelay) {
  const d = plies.map((ply) => {
    const p = Math.max(ply, 1);
    const seg = segments.find((s) => p >= s.from && p <= s.to);
    return seg ? seg.ms : def;
  });
  d[0] = Math.max(d[0], firstDelay);
  d[d.length - 1] = Math.max(d[d.length - 1], endDelay);
  return d;
}
