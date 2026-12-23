import * as ort from '/vendor/ort.webgpu.min.mjs';
import { preprocess as canvasPreprocess, decodeRaw } from '/lap02/shared/yolo.js';
import { median } from '/lap02/shared/bench.js';
import { createWasmPreprocessor } from '../shared/preprocess-wasm.js';
import { createGpuPreprocessor } from '../shared/preprocess-gpu.js';

const DIMS = [1, 3, 640, 640];

self.onmessage = async ({ data: { frame, rounds } }) => {
  try {
    self.postMessage({ results: await race(frame, rounds) });
  } catch (err) {
    self.postMessage({ error: err?.message ?? String(err) });
  } finally {
    frame.close();
  }
};

async function race(frame, rounds) {
  self.postMessage({ progress: 'Đang nạp model...' });
  if (!(await navigator.gpu?.requestAdapter())) throw new Error('Trình duyệt này không có WebGPU');
  ort.env.wasm.wasmPaths = '/vendor/';
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create('/models/yolo11n.onnx', { executionProviders: ['webgpu'] });
  const device = await ort.env.webgpu.device;         // ORT đã tạo device này, ta dùng chung

  const wasm = await createWasmPreprocessor();
  const gpu = createGpuPreprocessor(device, 640);

  // Mỗi cách: pre() chạy tiền xử lý, tensor() gói kết quả thành input của model.
  const fromCpu = ({ input }) => new ort.Tensor('float32', input, DIMS);
  const methods = [
    { name: '1. Canvas + vòng lặp JS', pre: () => canvasPreprocess(frame), tensor: fromCpu, read: (r) => r.input.slice() },
    { name: '2. C++ / WASM SIMD', pre: () => wasm(frame), tensor: fromCpu, read: (r) => r.input.slice() },
    {
      name: '3. WebGPU compute shader',
      pre: () => gpu(frame),
      tensor: ({ buffer }) => ort.Tensor.fromGpuBuffer(buffer, { dataType: 'float32', dims: DIMS }),
      read: (r) => readGpuBuffer(device, r.buffer),
      wait: () => device.queue.onSubmittedWorkDone(),   // chỉ dùng khi đo riêng bước pre
    },
  ];

  async function runModel(m) {
    const r = await m.pre();
    const input = m.tensor(r);
    const outputs = await session.run({ [session.inputNames[0]]: input });
    const output = outputs[session.outputNames[0]];
    const boxes = decodeRaw(output.data, r.box);
    input.dispose();
    output.dispose();
    return boxes;
  }

  // Chạy nháp, đồng thời giữ lại tensor của từng cách để đối chiếu.
  for (const m of methods) {
    m.preMs = []; m.totalMs = [];
    m.tensorData = await m.read(await m.pre());
    for (let i = 0; i < 3; i++) m.count = (await runModel(m)).length;
  }

  // Xen kẽ 3 cách trong mỗi vòng: máy nóng lên hay bận đột xuất thì cả ba cùng chịu.
  for (let i = 0; i < rounds; i++) {
    if (i % 5 === 0) self.postMessage({ progress: `Vòng ${i + 1}/${rounds}` });
    for (const m of methods) {
      const t0 = performance.now();
      await m.pre();
      await m.wait?.();
      m.preMs.push(performance.now() - t0);
    }
    for (const m of methods) {
      const t0 = performance.now();
      await runModel(m);
      m.totalMs.push(performance.now() - t0);
    }
  }

  return methods.map((m) => ({
    name: m.name, pre: median(m.preMs), total: median(m.totalMs), count: m.count,
    diff: meanAbsDiff(m.tensorData, methods[0].tensorData) * 255,
  }));
}

function meanAbsDiff(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

/** Kéo dữ liệu từ GPU về CPU. Bước này chậm, trong lab chỉ dùng để kiểm tra kết quả. */
async function readGpuBuffer(device, buffer) {
  const staging = device.createBuffer({ size: buffer.size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  const encoder = device.createCommandEncoder();
  encoder.copyBufferToBuffer(buffer, 0, staging, 0, buffer.size);
  device.queue.submit([encoder.finish()]);
  await staging.mapAsync(GPUMapMode.READ);
  const copy = new Float32Array(staging.getMappedRange()).slice();
  staging.destroy();
  return copy;
}
