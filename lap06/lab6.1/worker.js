// MỘT model dùng chung cho cả 4 camera, nhưng MỖI camera có tracker riêng.
// Nạp 4 bản model thì tốn gấp 4 bộ nhớ mà không nhanh hơn, vì chỉ có một GPU.
import * as ort from '/vendor/ort.webgpu.min.mjs';
import { serve } from '../../lap02/shared/worker-client.js';
import { decodeRaw } from '../../lap02/shared/yolo.js';
import { createGpuPreprocessor } from '../../lap03/shared/preprocess-gpu.js';
import { Tracker } from '../../lap05/shared/tracker.js';

let session, device, preprocess;
const trackers = new Map();

// Đếm số tài nguyên đang mở. Chạy ổn định thì hai số này phải luôn quay về 0.
const open = { frames: 0, tensors: 0 };
const leak = { frames: false, tensors: false };
const LEAK_LIMIT = 300;               // mỗi tensor bỏ quên mất khoảng 4 MB GPU: dừng ở khoảng 1,1 GB kẻo treo máy

serve({
  async init() {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) throw new Error('Trình duyệt này không có WebGPU');
    // Bài học của Lab 4.1: FP16 nhanh hơn mà không kém chính xác. GPU nào không tính được số 16 bit thì dùng FP32.
    const model = adapter.features.has('shader-f16') ? 'yolo11n-fp16' : 'yolo11n';
    ort.env.wasm.wasmPaths = '/vendor/';
    ort.env.wasm.numThreads = 1;
    session = await ort.InferenceSession.create(`/models/${model}.onnx`, {
      executionProviders: ['webgpu'],
      preferredOutputLocation: 'gpu-buffer',      // kết quả nằm lại trên GPU, ta tự quyết định lúc đọc về
    });
    device = await ort.env.webgpu.device;
    preprocess = createGpuPreprocessor(device, 640);
  },

  async detect({ frame, camera, t }) {
    open.frames++;
    const t0 = performance.now();
    let result;
    try {
      const { buffer, box } = preprocess(frame);
      const input = ort.Tensor.fromGpuBuffer(buffer, { dataType: 'float32', dims: [1, 3, 640, 640] });
      const { output0 } = await session.run({ images: input });
      open.tensors++;
      const data = await output0.getData();       // chép từ GPU về RAM

      // JS chỉ tự dọn bộ nhớ của JS. Tensor này giữ 2,8 MB bộ nhớ GPU mà bộ dọn rác không nhìn thấy.
      if (!leak.tensors || open.tensors > LEAK_LIMIT) {
        output0.dispose();
        open.tensors--;
      }

      if (!trackers.has(camera)) trackers.set(camera, new Tracker({ high: 0.4 }));
      const tracks = trackers.get(camera).update(decodeRaw(data, box, 0.2), t);
      result = tracks.map((k) => ({ id: k.id, ...k.box, cls: k.det.cls, score: k.det.score }));
    } finally {
      if (!leak.frames) {
        frame.close();
        open.frames--;
      }
    }
    return { tracks: result, ms: performance.now() - t0, open: { ...open } };
  },

  setLeak(value) { Object.assign(leak, value); },

  /** Chỉ trả lời khi GPU bị mất. */
  async lost() { return (await device.lost).reason; },
  killGpu() { device.destroy(); },
});
