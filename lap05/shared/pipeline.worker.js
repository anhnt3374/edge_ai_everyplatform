import { serve } from '../../lap02/shared/worker-client.js';
import { checkBackend } from '../../lap04/shared/model.js';
import { FacePipeline } from './face-pipeline.js';
import { PlatePipeline } from './plate-pipeline.js';

let pipeline = null;

serve({
  async init({ kind, ep, options }) {
    await checkBackend(ep);
    pipeline = await { face: FacePipeline, plate: PlatePipeline }[kind].create(ep, options);
    // Chạy nháp trên ảnh trống để biên dịch shader trước khi có hình thật.
    const blank = new OffscreenCanvas(640, 640);
    blank.getContext('2d').fillRect(0, 0, 640, 640);
    const frame = new VideoFrame(blank, { timestamp: 0 });
    await pipeline.detect(frame);
    frame.close();
  },

  async process({ frame, t }) {
    const t0 = performance.now();
    try {
      const result = await pipeline.process(frame, t);
      return { ...result, totalMs: performance.now() - t0 };
    } finally {
      frame.close();
    }
  },

  setOptions(options) { Object.assign(pipeline.options, options); },
  reloadPeople() { return pipeline.reload(); },

  /** Lấy vector từ ảnh chân dung để thêm người quen. Nhiều mặt thì lấy mặt to nhất. */
  async embedPhoto({ blob }) {
    const bitmap = await createImageBitmap(blob);
    const frame = new VideoFrame(bitmap, { timestamp: 0 });
    try {
      const faces = await pipeline.detect(frame);
      const face = faces.filter((f) => f.score > 0.6).sort((a, b) => (b.x2 - b.x1) - (a.x2 - a.x1))[0];
      if (!face) throw new Error('Không thấy khuôn mặt nào trong ảnh');
      return await pipeline.embed(frame, face);
    } finally {
      frame.close();
      bitmap.close();
    }
  },
});
