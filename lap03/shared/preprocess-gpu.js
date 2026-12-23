// Cách 3: compute shader trên GPU. Pixel đi từ decoder thẳng vào GPUBuffer của model, không về CPU.
import { letterbox } from './letterbox.js';

const WGSL = /* wgsl */`
struct Params {
  box: vec4f,        // dx, dy, dw, dh của letterbox
  size: u32,         // cạnh khung vuông
  bgr: u32,          // 1 = model muốn thứ tự BGR
  scale: f32,        // 1 = giá trị 0..1, 255 = giá trị 0..255
}
@group(0) @binding(0) var frame: texture_external;       // VideoFrame, GPU tự đổi YUV -> RGB
@group(0) @binding(1) var smp: sampler;                  // GPU tự nội suy khi thu nhỏ
@group(0) @binding(2) var<uniform> p: Params;
@group(0) @binding(3) var<storage, read_write> tensor: array<f32>;

// Hàm này chạy một lần cho MỖI điểm ảnh đầu ra, hàng nghìn điểm cùng lúc.
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let uv = (vec2f(id.xy) + 0.5 - p.box.xy) / p.box.zw;
  var rgb = vec3f(114.0 / 255.0);
  if (all(uv >= vec2f(0.0)) && all(uv < vec2f(1.0))) {
    rgb = textureSampleBaseClampToEdge(frame, smp, uv).rgb;
  }
  if (p.bgr == 1u) { rgb = rgb.bgr; }
  rgb *= p.scale;
  let n = p.size * p.size;                               // ghi theo CHW: hết mặt R tới G rồi B
  let i = id.y * p.size + id.x;
  tensor[i] = rgb.r;
  tensor[i + n] = rgb.g;
  tensor[i + 2u * n] = rgb.b;
}`;

/**
 * device: PHẢI là device của ONNX Runtime. Hai device khác nhau không đọc được buffer của nhau.
 * Trả về hàm nhận VideoFrame, cho ra { buffer, box }. Buffer được dùng lại ở lần gọi sau.
 */
export function createGpuPreprocessor(device, size, { bgr = false, scale = 1 } = {}) {
  const pipeline = device.createComputePipeline({
    layout: 'auto', compute: { module: device.createShaderModule({ code: WGSL }) },
  });
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const params = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const buffer = device.createBuffer({
    size: 3 * size * size * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
  });

  return function preprocess(frame) {
    const box = letterbox(frame.displayWidth, frame.displayHeight, size);
    const bytes = new ArrayBuffer(32);
    new Float32Array(bytes, 0, 4).set([box.dx, box.dy, box.dw, box.dh]);
    new Uint32Array(bytes, 16, 2).set([size, bgr ? 1 : 0]);
    new Float32Array(bytes, 24, 1)[0] = scale;
    device.queue.writeBuffer(params, 0, bytes);

    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        // Texture này chỉ sống trong lượt chạy hiện tại, nên phải tạo lại cho mỗi frame.
        { binding: 0, resource: device.importExternalTexture({ source: frame }) },
        { binding: 1, resource: sampler },
        { binding: 2, resource: { buffer: params } },
        { binding: 3, resource: { buffer } },
      ],
    });
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(Math.ceil(size / 8), Math.ceil(size / 8));
    pass.end();
    // submit() trả về ngay, GPU làm sau. Không cần chờ: lệnh của model xếp hàng ngay phía sau.
    device.queue.submit([encoder.finish()]);
    return { buffer, box };
  };
}
