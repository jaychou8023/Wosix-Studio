import { encodeFramesToGif, GifFrameInput } from '../core/gif-encoder';

interface GifWorkerRequest {
  frames: GifFrameInput[];
  maxColors?: number;
  dither?: boolean;
  loop?: number;
}

self.onmessage = (event: MessageEvent<GifWorkerRequest>) => {
  try {
    const { frames, maxColors = 256, dither = true, loop = 0 } = event.data;
    const bytes = encodeFramesToGif({
      frames,
      maxColors,
      dither,
      loop,
      onProgress: (percent) => {
        self.postMessage({ type: 'progress', percent });
      },
    });
    self.postMessage({ type: 'done', bytes }, [bytes.buffer]);
  } catch (err) {
    self.postMessage({
      type: 'error',
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
