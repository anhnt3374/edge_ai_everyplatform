// Hai thước đo dùng để biết model bị nén có còn đúng không.
import { iou } from '../../lap02/shared/yolo.js';

/**
 * mAP@0.5 cho model nhận diện vật thể: 1 là hoàn hảo, 0 là sai hết.
 * predictions, truths: mỗi phần tử ứng với 1 ảnh, là danh sách { cls, x1, y1, x2, y2, (score) }.
 */
export function meanAveragePrecision(predictions, truths) {
  const classes = new Set(truths.flat().map((t) => t.cls));
  const scores = [...classes].map((cls) => averagePrecision(
    predictions.map((boxes) => boxes.filter((b) => b.cls === cls)),
    truths.map((boxes) => boxes.filter((b) => b.cls === cls)),
  ));
  return scores.reduce((a, b) => a + b, 0) / scores.length;
}

/** AP của một lớp = diện tích dưới đường precision-recall. */
function averagePrecision(predictions, truths) {
  const total = truths.flat().length;
  const used = truths.map((t) => new Set());

  // Duyệt mọi dự đoán từ tự tin nhất trở xuống. Đúng = chồng hơn 50% lên một vật thể thật chưa ai nhận.
  const hits = predictions.flatMap((boxes, img) => boxes.map((b) => ({ b, img })))
    .sort((a, z) => z.b.score - a.b.score)
    .map(({ b, img }) => {
      let best = 0.5, match = -1;
      truths[img].forEach((t, i) => {
        const o = iou(b, t);
        if (o >= best && !used[img].has(i)) { best = o; match = i; }
      });
      if (match >= 0) used[img].add(match);
      return match >= 0;
    });

  const points = [];
  let correct = 0;
  hits.forEach((hit, i) => {
    if (hit) correct++;
    points.push({ recall: correct / total, precision: correct / (i + 1) });
  });
  // Tại mỗi mức recall, lấy precision tốt nhất có thể đạt được từ đó trở đi.
  for (let i = points.length - 2; i >= 0; i--) {
    points[i].precision = Math.max(points[i].precision, points[i + 1].precision);
  }
  let area = 0, last = 0;
  for (const p of points) {
    area += (p.recall - last) * p.precision;
    last = p.recall;
  }
  return area;
}

/** Hai vector giống hướng nhau cỡ nào: 1 là trùng, 0 là không liên quan. */
export function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / Math.sqrt(na * nb);
}
