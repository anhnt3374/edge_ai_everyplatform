// Chạy trên thread riêng: không có DOM, chỉ nhận message và vẽ lên OffscreenCanvas.
import { processFrame } from './work.js';

let ctx = null;

self.onmessage = ({ data }) => {
  switch (data.type) {
    case 'init':
      // Canvas đã được chuyển hẳn sang đây; vẽ ở đây là hiện lên trang, không qua Main Thread.
      ctx = data.canvas.getContext('2d', { willReadFrequently: true });
      break;

    case 'frame': {
      const { frame, workMs } = data;
      let timing;
      try {
        timing = processFrame(ctx, frame, workMs);
      } finally {
        frame.close();   // BẮT BUỘC: frame giữ bộ nhớ của decoder, GC không dọn kịp
      }
      self.postMessage({ type: 'done', timing });
      break;
    }

    case 'bench':
      data.payload.close?.();   // chỉ VideoFrame mới có close()
      self.postMessage({ type: 'bench-done' });
      break;
  }
};
