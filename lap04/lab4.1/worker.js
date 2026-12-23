// Chấm điểm MỘT model trên MỘT backend. Trang chính tạo Worker mới cho mỗi tổ hợp.
import * as ort from '/vendor/ort.webgpu.min.mjs';
import { preprocess, decodeRaw } from '/lap02/shared/yolo.js';
import { median } from '/lap02/shared/bench.js';

self.onmessage = async ({ data }) => {
  try {
    self.postMessage({ result: await evaluate(data) });
  } catch (err) {
    self.postMessage({ error: err?.message ?? String(err) });
  }
};

// Chậm hơn mức này (ms/ảnh) thì chỉ đo tốc độ trên vài ảnh rồi dừng, khỏi bắt bạn ngồi chờ.
const TOO_SLOW = 500;

async function evaluate({ url, kind, ep, images }) {
  ort.env.wasm.wasmPaths = '/vendor/';
  ort.env.wasm.numThreads = ep === 'wasm' ? 4 : 1;
  if (ep === 'webgpu' && !(await navigator.gpu?.requestAdapter())) throw new Error('không có WebGPU');

  const model = await (await fetch(url)).arrayBuffer();
  const session = await ort.InferenceSession.create(model, { executionProviders: [ep] });
  const prepare = kind === 'yolo' ? yoloInput : faceInput;

  const times = [], outputs = [];
  for (let i = -3; i < images.length; i++) {            // 3 lượt đầu là chạy nháp
    const bitmap = await createImageBitmap(images[Math.max(i, 0)], { colorSpaceConversion: 'none' });
    const { input, dims, box } = prepare(bitmap);
    bitmap.close();
    const tensor = new ort.Tensor('float32', input, dims);
    const t0 = performance.now();
    const out = (await session.run({ [session.inputNames[0]]: tensor }))[session.outputNames[0]];
    const ms = performance.now() - t0;
    tensor.dispose();
    if (i >= 0) {
      times.push(ms);
      // Ngưỡng thấp 0.01: mAP cần cả những dự đoán kém tự tin để vẽ đủ đường precision-recall.
      outputs.push(kind === 'yolo' ? decodeRaw(out.data, box, 0.01) : out.data.slice());
    }
    out.dispose();
    if (times.length === 5 && median(times) > TOO_SLOW) break;
  }
  return { bytes: model.byteLength, ms: median(times), outputs, complete: outputs.length === images.length };
}

function yoloInput(bitmap) {
  const frame = new VideoFrame(bitmap, { timestamp: 0 });
  const r = preprocess(frame);
  frame.close();
  return { ...r, dims: [1, 3, 640, 640] };
}

const ctx = new OffscreenCanvas(112, 112).getContext('2d', { willReadFrequently: true });
function faceInput(bitmap) {
  ctx.drawImage(bitmap, 0, 0);
  const px = ctx.getImageData(0, 0, 112, 112).data;
  const n = 112 * 112, input = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) input[c * n + i] = px[i * 4 + c];   // SFace nhận 0..255
  return { input, dims: [1, 3, 112, 112] };
}
