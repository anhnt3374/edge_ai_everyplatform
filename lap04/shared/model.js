// Vỏ bọc một model ONNX: tự chọn cách tiền xử lý theo backend.
//   webgpu -> compute shader, tensor nằm sẵn trên GPU (Lab 3.1)
//   wasm   -> canvas + vòng lặp JS (Lab 2.1)
import * as ort from '/vendor/ort.webgpu.min.mjs';
import { createGpuPreprocessor } from '../../lap03/shared/preprocess-gpu.js';
import { letterbox } from '../../lap03/shared/letterbox.js';

ort.env.wasm.wasmPaths = '/vendor/';

export async function checkBackend(ep) {
  if (ep === 'webgpu' && !(await navigator.gpu?.requestAdapter())) {
    throw new Error('Trình duyệt này không có WebGPU, hãy chọn WASM hoặc mở bằng scripts/chrome.sh');
  }
  ort.env.wasm.numThreads = ep === 'wasm' ? 4 : 1;
}

export class Model {
  /** size: cạnh input vuông. bgr, scale: model muốn thứ tự màu và khoảng giá trị nào. */
  static async load(url, ep, { size = 0, bgr = false, scale = 1 } = {}) {
    const m = new Model();
    m.session = await ort.InferenceSession.create(url, { executionProviders: [ep] });
    m.options = { size, bgr, scale };
    if (size && ep === 'webgpu') m.gpu = createGpuPreprocessor(await ort.env.webgpu.device, size, m.options);
    return m;
  }

  /** Chạy trên cả khung hình. use(outputs, box) phải lấy xong dữ liệu trước khi trả về. */
  async runFrame(frame, use) {
    const { size, bgr, scale } = this.options;
    const dims = [1, 3, size, size];
    if (this.gpu) {
      const { buffer, box } = this.gpu(frame);
      return this.runTensor(ort.Tensor.fromGpuBuffer(buffer, { dataType: 'float32', dims }), (out) => use(out, box));
    }
    const box = letterbox(frame.displayWidth, frame.displayHeight, size);
    this.crop ??= new Cropper(size, size);
    const { scale: s, dx, dy } = box;
    const input = this.crop.take(frame, [s, 0, 0, s, dx, dy], { bgr, scale });
    return this.runTensor(new ort.Tensor('float32', input, dims), (out) => use(out, box));
  }

  /** Chạy trên dữ liệu đã cắt sẵn (khuôn mặt, biển số). */
  runCrop(input, width, height, use) {
    return this.runTensor(new ort.Tensor('float32', input, [1, 3, height, width]), use);
  }

  async runTensor(tensor, use) {
    const outputs = await this.session.run({ [this.session.inputNames[0]]: tensor });
    tensor.dispose();
    try {
      return use(outputs);
    } finally {
      for (const name in outputs) outputs[name].dispose();      // quên dòng này là rò rỉ bộ nhớ (Lab 6.1)
    }
  }
}

/** Cắt một vùng của frame ra ảnh nhỏ cỡ cố định, có thể xoay và phóng, rồi đổi sang CHW. */
export class Cropper {
  constructor(width, height) {
    this.canvas = new OffscreenCanvas(width, height);
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    // Mặc định canvas thu nhỏ kiểu nhanh mà thô, làm gãy nét chữ trên biển số. 'high' lấy trung bình cả vùng.
    this.ctx.imageSmoothingQuality = 'high';
    this.data = new Float32Array(3 * width * height);
  }

  /** matrix: [a, b, c, d, e, f] như setTransform(), đưa tọa độ trên frame về tọa độ trên ảnh cắt. */
  take(source, matrix, { bgr = false, scale = 1 } = {}) {
    const { ctx, canvas: { width, height }, data } = this;
    ctx.resetTransform();
    ctx.fillStyle = 'rgb(114,114,114)';
    ctx.fillRect(0, 0, width, height);
    ctx.setTransform(...matrix);
    ctx.drawImage(source, 0, 0);
    const px = ctx.getImageData(0, 0, width, height).data;
    const n = width * height, k = scale / 255, [r, b] = bgr ? [2, 0] : [0, 2];
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      data[i] = px[p + r] * k;
      data[i + n] = px[p + 1] * k;
      data[i + 2 * n] = px[p + b] * k;
    }
    return data;
  }
}
