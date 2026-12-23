// Toàn bộ việc nặng nằm ở đây: ONNX Runtime + pre + infer + post. Main Thread chỉ gửi frame.
import * as ort from '/vendor/ort.webgpu.min.mjs';
import { preprocess, decodeRaw, decodeNms, SIZE } from './yolo.js';
import { serve } from './worker-client.js';

let session = null;
let nmsInGraph = false;
let profileLines = null;

serve({ init, detect, endProfile });

async function init({ model, ep, threads, profile, nms, wasmBinary }) {
  nmsInGraph = nms;
  ort.env.wasm.wasmPaths = '/vendor/';
  if (wasmBinary) ort.env.wasm.wasmBinary = wasmBinary;   // Lab 2.3: runtime lấy từ OPFS
  // Phải đặt TRƯỚC khi tạo session đầu tiên, sau đó không đổi được nữa.
  // Vì vậy mỗi cấu hình trong lab dùng một Worker mới.
  ort.env.wasm.numThreads = threads;

  // ORT có thể lặng lẽ chạy bằng CPU khi không có GPU, làm số đo sai: kiểm tra trước.
  if (ep === 'webgpu' && !(await navigator.gpu?.requestAdapter())) {
    throw new Error('Trình duyệt này không có WebGPU');
  }
  if (profile) captureProfile();

  const t0 = performance.now();
  session = await ort.InferenceSession.create(model, {
    executionProviders: [ep],
    graphOptimizationLevel: 'all',
    enableProfiling: profile,
  });
  const t1 = performance.now();

  // Lần chạy đầu luôn chậm (WebGPU phải biên dịch shader): chạy nháp để không lẫn vào số đo.
  await infer(new Float32Array(3 * SIZE * SIZE));
  return { createMs: t1 - t0, warmupMs: performance.now() - t1 };
}

async function infer(input) {
  const tensor = new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]);
  const outputs = await session.run({ [session.inputNames[0]]: tensor });
  tensor.dispose();
  return outputs[session.outputNames[0]];
}

async function detect({ frame }) {
  try {
    const t0 = performance.now();
    const { input, box } = preprocess(frame);
    const t1 = performance.now();
    // Kết quả được trả về RAM, nên thời gian này đã gồm cả việc chờ GPU làm xong.
    const output = await infer(input);
    const t2 = performance.now();
    const boxes = nmsInGraph ? decodeNms(output.data, box) : decodeRaw(output.data, box);
    const t3 = performance.now();
    output.dispose();
    return { boxes, pre: t1 - t0, infer: t2 - t1, post: t3 - t2 };
  } finally {
    frame.close();
  }
}

// ---------- Profiler (Lab 2.2) ----------
// Bản web của ORT không ghi file profile mà in từng dòng JSON ra console, nên phải chặn console lại.

function captureProfile() {
  profileLines = [];
  for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
    const original = console[level].bind(console);
    console[level] = (...args) => {
      const text = String(args[0]);
      if (/^\s*\[?\s*\{"cat"/.test(text)) profileLines.push(text); else original(...args);
    };
  }
}

function endProfile() {
  session.endProfiling();   // tới lúc này ORT mới in ra
  const nodes = [];
  for (const line of profileLines.join('\n').split('\n')) {
    let event;
    try { event = JSON.parse(line.trim().replace(/^\[/, '').replace(/[,\]]+$/, '')); } catch { continue; }
    if (event.cat !== 'Node' || !event.name.endsWith('_kernel_time')) continue;
    nodes.push({
      name: event.name.replace(/_kernel_time$/, ''),
      op: event.args.op_name,
      onGpu: event.args.provider === 'WebGpuExecutionProvider',
      us: event.dur,
    });
  }
  return nodes;
}
