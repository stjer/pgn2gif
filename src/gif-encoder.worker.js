import * as gifenc from 'gifenc';

const { GIFEncoder, quantize, applyPalette } = gifenc.GIFEncoder ? gifenc : gifenc.default;
let gif;

self.onmessage = ({ data }) => {
  try {
    if (data.type === 'start') {
      gif = GIFEncoder();
      self.postMessage({ type: 'ready' });
    } else if (data.type === 'frame') {
      const pixels = new Uint8ClampedArray(data.pixels);
      const palette = quantize(pixels, 256, { format: 'rgb565' });
      const index = applyPalette(pixels, palette, 'rgb565');
      gif.writeFrame(index, data.width, data.height, { palette, delay: data.delay });
      self.postMessage({ type: 'frame-done' });
    } else if (data.type === 'finish') {
      gif.finish();
      const bytes = gif.bytes();
      const result = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      self.postMessage({ type: 'done', result }, [result]);
      gif = null;
    }
  } catch (error) {
    self.postMessage({ type: 'error', message: error instanceof Error ? error.message : 'GIF 인코딩에 실패했어요.' });
  }
};
