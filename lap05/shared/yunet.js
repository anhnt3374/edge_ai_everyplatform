// Đọc kết quả của YuNet, model tìm khuôn mặt chỉ nặng 0,2 MB.
import { nms } from '../../lap02/shared/yolo.js';

export const YUNET_SIZE = 640;

/**
 * YuNet chia ảnh thành lưới ô 8, 16 và 32 pixel (ô nhỏ bắt mặt nhỏ, ô lớn bắt mặt lớn).
 * Mỗi ô trả lời: có mặt không, box lệch bao nhiêu so với ô, và 5 điểm mắt mũi miệng ở đâu.
 */
export function decodeYunet(outputs, box, minScore = 0.3) {
  const faces = [];
  for (const stride of [8, 16, 32]) {
    const cols = YUNET_SIZE / stride;
    const cls = outputs[`cls_${stride}`].data, obj = outputs[`obj_${stride}`].data;
    const reg = outputs[`bbox_${stride}`].data, kps = outputs[`kps_${stride}`].data;
    for (let i = 0; i < cls.length; i++) {
      const score = Math.sqrt(Math.max(0, cls[i]) * Math.max(0, obj[i]));
      if (score < minScore) continue;
      const col = i % cols, row = Math.floor(i / cols);
      const cx = (col + reg[i * 4]) * stride, cy = (row + reg[i * 4 + 1]) * stride;
      const w = Math.exp(reg[i * 4 + 2]) * stride, h = Math.exp(reg[i * 4 + 3]) * stride;
      const landmarks = Array.from({ length: 5 }, (_, k) => [
        (kps[i * 10 + k * 2] + col) * stride, (kps[i * 10 + k * 2 + 1] + row) * stride,
      ]);
      faces.push({ x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2, score, cls: 0, landmarks });
    }
  }
  const toX = (x) => (x - box.dx) / box.scale, toY = (y) => (y - box.dy) / box.scale;
  return nms(faces).map((f) => ({
    ...f, x1: toX(f.x1), y1: toY(f.y1), x2: toX(f.x2), y2: toY(f.y2),
    landmarks: f.landmarks.map(([x, y]) => [toX(x), toY(y)]),
  }));
}
