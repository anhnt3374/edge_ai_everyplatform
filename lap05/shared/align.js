// Căn thẳng khuôn mặt. Model nhận dạng được dạy bằng những khuôn mặt có mắt, mũi, miệng nằm ở ĐÚNG
// các vị trí này trên ảnh 112x112. Đưa mặt nghiêng hay lệch vào thì vector ra sai ngay.
export const FACE_SIZE = 112;
const TEMPLATE = [
  [38.2946, 51.6963], [73.5318, 51.5014],         // hai mắt
  [56.0252, 71.7366],                             // mũi
  [41.5493, 92.3655], [70.7299, 92.2041],         // hai khóe miệng
];

/**
 * Tìm phép xoay + phóng to + dịch chuyển đưa 5 điểm trên mặt về gần khuôn mẫu nhất (bình phương tối
 * thiểu). Không cho phép kéo méo, vì kéo méo làm mặt thành người khác.
 * Trả về [a, b, c, d, e, f], đúng thứ tự tham số của canvas setTransform().
 */
export function similarityTransform(points, target = TEMPLATE) {
  const mean = (list, i) => list.reduce((s, p) => s + p[i], 0) / list.length;
  const mx = mean(points, 0), my = mean(points, 1), mu = mean(target, 0), mv = mean(target, 1);
  let a = 0, b = 0, norm = 0;
  points.forEach(([px, py], i) => {
    const x = px - mx, y = py - my, u = target[i][0] - mu, v = target[i][1] - mv;
    a += x * u + y * v;                           // phần "cùng hướng": cos(góc) x tỷ lệ
    b += x * v - y * u;                           // phần "vuông góc": sin(góc) x tỷ lệ
    norm += x * x + y * y;
  });
  a /= norm;
  b /= norm;
  return [a, b, -b, a, mu - a * mx + b * my, mv - b * mx - a * my];
}
