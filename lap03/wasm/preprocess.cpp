// Tiền xử lý bằng C++, biên dịch ra WebAssembly: ảnh YUV từ decoder -> tensor RGB [3, 640, 640].
//
// Điểm khác với cách dùng canvas: ở đây ta đọc thẳng dữ liệu YUV gốc và làm thu nhỏ + đổi màu +
// chuyển sang CHW trong MỘT lượt duyệt. Canvas phải làm từng việc một và đi qua ảnh RGBA trung gian.
#include <wasm_simd128.h>
#include <cstdint>

constexpr int SIZE = 640;
static uint8_t yuv[3840 * 2160 * 3 / 2];        // đủ chỗ cho 1 frame 4K
static float out[3 * SIZE * SIZE];

// Vị trí cần lấy mẫu trên một dòng: nằm giữa điểm i0 và i1, nghiêng về i1 một lượng w (0..1).
struct Sample { int i0, i1; float w; };

static Sample sample_at(float pos, int limit) {
  if (pos < 0) pos = 0;
  if (pos > limit - 1) pos = limit - 1;
  int i = static_cast<int>(pos);
  return { i, i + 1 < limit ? i + 1 : i, pos - i };
}

// Nội suy song tuyến tính: trộn 4 điểm xung quanh theo khoảng cách.
static inline float bilinear(const uint8_t* r0, const uint8_t* r1, float wy, const Sample& s, int step) {
  float top = r0[s.i0 * step] + (r0[s.i1 * step] - r0[s.i0 * step]) * s.w;
  float bot = r1[s.i0 * step] + (r1[s.i1 * step] - r1[s.i0 * step]) * s.w;
  return top + (bot - top) * wy;
}

extern "C" {

uint8_t* input_ptr() { return yuv; }
int input_capacity() { return sizeof(yuv); }
float* output_ptr() { return out; }

// *_off, *_stride: vị trí và độ dài dòng của từng mặt phẳng trong bộ đệm yuv.
// uv_step: 1 với I420 (U và V nằm riêng), 2 với NV12 (U V xen kẽ).
// dx, dy, dw, dh: vùng đặt ảnh trong khung 640x640 (letterbox).
// y_mul .. b_u: hệ số đổi màu, tính bên JS vì phụ thuộc chuẩn màu của video.
void preprocess(int w, int h, int y_off, int y_stride, int u_off, int u_stride, int v_off, int v_stride, int uv_step,
                int dx, int dy, int dw, int dh,
                float y_mul, float y_sub, float r_v, float g_u, float g_v, float b_u) {
  const int n = SIZE * SIZE;
  const v128_t grey = wasm_f32x4_splat(114.0f / 255.0f);
  for (int i = 0; i < 3 * n; i += 4) wasm_v128_store(out + i, grey);

  // Vị trí theo chiều ngang giống nhau ở mọi dòng, nên tính 1 lần rồi dùng lại.
  static Sample xs[SIZE], cxs[SIZE];
  const float sx = static_cast<float>(w) / dw, sy = static_cast<float>(h) / dh;
  for (int x = 0; x < dw; x++) {
    const float pos = (x + 0.5f) * sx;
    xs[x] = sample_at(pos - 0.5f, w);
    cxs[x] = sample_at(pos * 0.5f - 0.5f, w / 2);     // U, V chỉ có một nửa độ phân giải
  }

  alignas(16) static float Y[SIZE + 4], U[SIZE + 4], V[SIZE + 4];
  const v128_t zero = wasm_f32x4_splat(0), one = wasm_f32x4_splat(1);
  const v128_t k = wasm_f32x4_splat(1.0f / 255.0f), half = wasm_f32x4_splat(128);

  for (int y = 0; y < dh; y++) {
    const float pos = (y + 0.5f) * sy;
    const Sample r = sample_at(pos - 0.5f, h), c = sample_at(pos * 0.5f - 0.5f, h / 2);
    const uint8_t *y0 = yuv + y_off + r.i0 * y_stride, *y1 = yuv + y_off + r.i1 * y_stride;
    const uint8_t *u0 = yuv + u_off + c.i0 * u_stride, *u1 = yuv + u_off + c.i1 * u_stride;
    const uint8_t *v0 = yuv + v_off + c.i0 * v_stride, *v1 = yuv + v_off + c.i1 * v_stride;

    // Bước 1: thu nhỏ. Phải đọc các điểm nằm rải rác nên làm từng điểm một.
    for (int x = 0; x < dw; x++) {
      Y[x] = bilinear(y0, y1, r.w, xs[x], 1);
      U[x] = bilinear(u0, u1, c.w, cxs[x], uv_step);
      V[x] = bilinear(v0, v1, c.w, cxs[x], uv_step);
    }

    // Bước 2: đổi YUV -> RGB. Dữ liệu đã liền nhau nên SIMD tính 4 điểm mỗi lệnh.
    float* R = out + (dy + y) * SIZE + dx;
    for (int x = 0; x < dw; x += 4) {
      const v128_t luma = wasm_f32x4_mul(wasm_f32x4_sub(wasm_v128_load(Y + x), wasm_f32x4_splat(y_sub)), wasm_f32x4_splat(y_mul));
      const v128_t u = wasm_f32x4_sub(wasm_v128_load(U + x), half), v = wasm_f32x4_sub(wasm_v128_load(V + x), half);
      v128_t rgb[3] = {
        wasm_f32x4_add(luma, wasm_f32x4_mul(v, wasm_f32x4_splat(r_v))),
        wasm_f32x4_add(luma, wasm_f32x4_add(wasm_f32x4_mul(u, wasm_f32x4_splat(g_u)), wasm_f32x4_mul(v, wasm_f32x4_splat(g_v)))),
        wasm_f32x4_add(luma, wasm_f32x4_mul(u, wasm_f32x4_splat(b_u))),
      };
      const int count = dw - x < 4 ? dw - x : 4;       // cuối dòng có thể lẻ, không được ghi lố
      for (int ch = 0; ch < 3; ch++) {
        const v128_t p = wasm_f32x4_min(one, wasm_f32x4_max(zero, wasm_f32x4_mul(rgb[ch], k)));
        float* dst = R + ch * n + x;
        if (count == 4) { wasm_v128_store(dst, p); continue; }
        alignas(16) float tmp[4];
        wasm_v128_store(tmp, p);
        for (int i = 0; i < count; i++) dst[i] = tmp[i];
      }
    }
  }
}

}  // extern "C"
