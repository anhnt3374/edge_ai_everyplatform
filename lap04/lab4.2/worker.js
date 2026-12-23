import { serve } from '/lap02/shared/worker-client.js';
import { checkBackend } from '../shared/model.js';
import { PlateReader } from '../shared/plate-reader.js';

let reader = null;

serve({
  async init({ ep, ocrUrl }) {
    await checkBackend(ep);
    reader = await PlateReader.load(ep, ocrUrl);
  },

  async read({ blob }) {
    const bitmap = await createImageBitmap(blob);
    const frame = new VideoFrame(bitmap, { timestamp: 0 });
    try {
      const whole = { x1: 0, y1: 0, x2: bitmap.width, y2: bitmap.height };
      const t0 = performance.now();
      // Ảnh chụp quá sát thì model tìm biển không nhận ra: coi cả ảnh là biển.
      const plate = (await reader.findIn(frame, whole)) ?? whole;
      const t1 = performance.now();
      const chars = await reader.read(frame, plate);
      return { chars, findMs: t1 - t0, readMs: performance.now() - t1, image: await createImageBitmap(reader.lastCrop) };
    } finally {
      frame.close();
      bitmap.close();
    }
  },
});
