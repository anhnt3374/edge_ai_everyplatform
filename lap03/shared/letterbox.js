/** Đặt ảnh w x h vào khung vuông size x size, giữ tỷ lệ, canh giữa. Phần thừa được tô xám. */
export function letterbox(w, h, size) {
  const scale = Math.min(size / w, size / h);
  const dw = Math.round(w * scale), dh = Math.round(h * scale);
  return { scale, dw, dh, dx: (size - dw) >> 1, dy: (size - dh) >> 1 };
}
