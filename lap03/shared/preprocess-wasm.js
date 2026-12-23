// Cách 2: C++ biên dịch sang WASM SIMD. JS chỉ làm 2 việc: đưa YUV vào bộ nhớ WASM và gọi hàm.
import { letterbox } from './letterbox.js';

const SIZE = 640;

export async function createWasmPreprocessor() {
  const url = new URL('../wasm/preprocess.wasm', import.meta.url);
  const { instance } = await WebAssembly.instantiateStreaming(fetch(url), {});
  const wasm = instance.exports;
  // Bộ nhớ của WASM chỉ là một ArrayBuffer lớn: JS và C++ cùng nhìn vào một chỗ, không phải copy qua lại.
  const input = new Uint8Array(wasm.memory.buffer, wasm.input_ptr(), wasm.input_capacity());
  const output = new Float32Array(wasm.memory.buffer, wasm.output_ptr(), 3 * SIZE * SIZE);

  return async function preprocess(frame) {
    const uvStep = { I420: 1, NV12: 2 }[frame.format];
    if (!uvStep) throw new Error(`Chưa hỗ trợ định dạng ${frame.format}, cần I420 hoặc NV12`);
    if (frame.allocationSize() > input.length) throw new Error('Frame lớn hơn 4K');

    const planes = await frame.copyTo(input);          // decoder -> bộ nhớ WASM, không qua canvas
    const [y, u] = planes;
    const v = planes[2] ?? { offset: u.offset + 1, stride: u.stride };   // NV12: V nằm ngay sau U
    const { width: w, height: h } = frame.visibleRect;
    const box = letterbox(w, h, SIZE);
    wasm.preprocess(w, h, y.offset, y.stride, u.offset, u.stride, v.offset, v.stride, uvStep,
      box.dx, box.dy, box.dw, box.dh, ...yuvToRgb(frame.colorSpace, h));
    return { input: output, box };
  };
}

/** Hệ số đổi YUV -> RGB. Dùng sai chuẩn thì ảnh vẫn hiện bình thường, chỉ lệch màu nhẹ, rất khó phát hiện. */
function yuvToRgb({ matrix, fullRange }, height) {
  // Video không ghi rõ chuẩn thì theo thông lệ: HD dùng BT.709, nhỏ hơn dùng BT.601.
  const is709 = matrix ? matrix === 'bt709' : height >= 720;
  const [kr, kb] = is709 ? [0.2126, 0.0722] : [0.299, 0.114];
  const kg = 1 - kr - kb;
  // Phần lớn camera dùng dải hẹp: đen = 16, trắng = 235, thay vì 0 và 255.
  const yMul = fullRange ? 1 : 255 / 219, cMul = fullRange ? 1 : 255 / 224;
  return [
    yMul, fullRange ? 0 : 16,
    2 * (1 - kr) * cMul,                        // V -> R
    -2 * (1 - kb) * kb / kg * cMul,             // U -> G
    -2 * (1 - kr) * kr / kg * cMul,             // V -> G
    2 * (1 - kb) * cMul,                        // U -> B
  ];
}
