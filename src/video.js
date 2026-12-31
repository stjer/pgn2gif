import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, WebMOutputFormat, canEncodeVideo } from 'mediabunny';

// Variable timestamps keep long stills cheap without quantizing GIF timing to a fixed video fps.
export async function encodeVideo({ format, canvas, frames, draw, onProgress, signal }) {
  const mp4 = format === 'mp4';
  const width = canvas.width + canvas.width % 2, height = canvas.height + canvas.height % 2;
  const bitrate = Math.max(2000000, width * height * 8);
  const estimatedBytes = bitrate * frames.reduce((total, frame) => total + frame.duration, 0) / 8000;
  if (estimatedBytes > 120 * 1024 * 1024) {
    throw new Error('예상 동영상 크기가 120MB를 넘어요. 구간이나 보드 크기를 줄여 주세요.');
  }
  const config = { width, height, bitrate };
  let codec = mp4 ? 'avc' : 'vp9';
  if (!await canEncodeVideo(codec, config)) {
    if (!mp4 && await canEncodeVideo('vp8', config)) codec = 'vp8';
    else throw new Error(mp4 ? '이 브라우저에서는 MP4를 만들 수 없어요. WebM을 선택해 주세요.' : '이 브라우저에서는 WebM을 만들 수 없어요. MP4 또는 GIF를 선택해 주세요.');
  }
  const surface = Object.assign(document.createElement('canvas'), { width, height });
  const ctx = surface.getContext('2d', { alpha: false });
  const output = new Output({ format: mp4 ? new Mp4OutputFormat() : new WebMOutputFormat(), target: new BufferTarget() });
  const source = new CanvasSource(surface, { codec, bitrate, keyFrameInterval: 2 });
  output.addVideoTrack(source);
  await output.start();
  try {
    for (const [i, frame] of frames.entries()) {
      signal.throwIfAborted();
      draw(i);
      ctx.drawImage(canvas, 0, 0, width, height);
      await source.add(frame.time / 1000, frame.duration / 1000);
      onProgress((i + 1) / frames.length);
      if (i % 8 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    }
    await output.finalize();
    return new Blob([output.target.buffer], { type: `video/${format}` });
  } catch (error) {
    await output.cancel().catch(() => {});
    throw error;
  }
}
