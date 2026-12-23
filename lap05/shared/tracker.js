// Tracker kiểu ByteTrack rút gọn: gắn số ID cố định cho từng vật thể qua nhiều frame.
//
// Model nhận diện không có trí nhớ: frame nào nó cũng trả về một danh sách box mới. Tracker trả lời
// câu hỏi "box này là người nào ở frame trước?" bằng 2 bước:
//   1. Dự đoán: mỗi vật thể đang di chuyển thế nào thì giờ phải ở đâu (Kalman filter).
//   2. Ghép: box nào chồng nhiều nhất lên vị trí dự đoán thì là vật thể đó (IoU).
import { iou } from '../../lap02/shared/yolo.js';

/** Kalman filter cho MỘT con số (vd hoành độ tâm box): theo dõi giá trị x và tốc độ v của nó. */
export class Kalman1D {
  constructor(x, noise) {
    this.x = x;
    this.v = 0;
    this.r = noise * noise;                       // phép đo sai cỡ nào
    // Độ không chắc chắn: của x, của v, và mức liên quan giữa hai cái. Lúc đầu chưa biết gì về tốc độ.
    this.pxx = this.r; this.pxv = 0; this.pvv = (noise * 40) ** 2;
    this.accel = (noise * 60) ** 2;               // vật thể có thể đổi tốc độ nhanh cỡ nào
  }

  /** Thời gian trôi qua dt giây: x trôi theo v, và ta bớt chắc chắn đi. */
  predict(dt) {
    this.x += this.v * dt;
    this.pxx += dt * (2 * this.pxv + dt * this.pvv) + this.accel * dt ** 4 / 4;
    this.pxv += dt * this.pvv + this.accel * dt ** 3 / 2;
    this.pvv += this.accel * dt ** 2;
  }

  /** Có phép đo z: nhích x về phía z. Càng không chắc về x thì nhích càng nhiều. */
  update(z) {
    const kx = this.pxx / (this.pxx + this.r), kv = this.pxv / (this.pxx + this.r);
    const error = z - this.x;
    this.x += kx * error;
    this.v += kv * error;
    this.pvv -= kv * this.pxv;
    this.pxv *= 1 - kx;
    this.pxx *= 1 - kx;
  }
}

class Track {
  constructor(id, det, t) {
    this.id = id;
    this.born = this.seen = t;
    this.hits = 1;
    this.data = {};                               // chỗ để các bước sau gắn thêm: tên người, biển số...
    const noise = Math.max(det.x2 - det.x1, det.y2 - det.y1) / 20;   // vật to thì sai số pixel cũng to
    this.filters = toCenter(det).map((v) => new Kalman1D(v, noise));
    this.det = det;
  }
  predict(dt) { for (const f of this.filters) f.predict(dt); }
  update(det, t) {
    toCenter(det).forEach((v, i) => this.filters[i].update(v));
    this.det = det;
    this.seen = t;
    this.hits++;
  }
  get box() {
    const [cx, cy, w, h] = this.filters.map((f) => f.x);
    return { x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2 };
  }
}

const toCenter = (b) => [(b.x1 + b.x2) / 2, (b.y1 + b.y2) / 2, b.x2 - b.x1, b.y2 - b.y1];

export class Tracker {
  /**
   * high: điểm từ mức này trở lên mới được tạo ID mới.
   * minHits: thấy đủ số lần này mới coi là thật, để bỏ các box chớp tắt.
   * maxLost: mất dấu quá số giây này thì quên hẳn.
   */
  constructor({ high = 0.5, minIou = 0.2, minHits = 2, maxLost = 1 } = {}) {
    Object.assign(this, { high, minIou, minHits, maxLost });
    this.tracks = [];
    this.nextId = 1;
    this.time = null;
    this.lastUpdate = null;                       // lần gần nhất có chạy model nhận diện
  }

  /** Chỉ dự đoán, dùng cho những frame không chạy model nhận diện. t tính bằng giây. */
  predict(t) {
    // Dùng thời gian thật chứ không đếm frame: trong trình duyệt, số frame bị bỏ thay đổi liên tục.
    const dt = this.time === null ? 0 : Math.max(0, t - this.time);
    this.time = t;
    for (const track of this.tracks) track.predict(dt);
    this.tracks = this.tracks.filter((k) => t - k.seen <= this.maxLost);
    return this.active(t);
  }

  update(detections, t) {
    this.predict(t);
    const strong = detections.filter((d) => d.score >= this.high);
    const weak = detections.filter((d) => d.score < this.high);

    // Ý hay của ByteTrack: box điểm thấp thường là vật bị che một phần, không phải rác.
    // Cho box mạnh ghép trước, phần còn lại mới thử ghép với box yếu. Box yếu không được tạo ID mới.
    const lost = this.match(this.tracks, strong, t);
    this.match(lost.tracks, weak, t);
    for (const det of lost.detections) this.tracks.push(new Track(this.nextId++, det, t));
    this.lastUpdate = t;
    return this.active(t);
  }

  match(tracks, detections, t) {
    const pairs = [];
    for (const track of tracks) {
      const box = track.box;
      for (const det of detections) {
        const overlap = det.cls === track.det.cls ? iou(box, det) : 0;
        if (overlap >= this.minIou) pairs.push({ track, det, overlap });
      }
    }
    // Ghép tham lam: cặp chồng nhau nhiều nhất trước. SORT gốc dùng thuật toán Hungarian để tối ưu
    // tổng thể; khác biệt chỉ đáng kể khi nhiều vật thể chen sát nhau.
    pairs.sort((a, b) => b.overlap - a.overlap);
    const tracksLeft = new Set(tracks), detsLeft = new Set(detections);
    for (const { track, det } of pairs) {
      if (!tracksLeft.has(track) || !detsLeft.has(det)) continue;
      track.update(det, t);
      tracksLeft.delete(track);
      detsLeft.delete(det);
    }
    return { tracks: [...tracksLeft], detections: [...detsLeft] };
  }

  /**
   * Các vật thể đáng tin và vừa mới thấy. "Vừa mới" là có mặt ở lần tìm gần nhất, hoặc mới mất dưới 0,3 giây.
   * Chỉ dùng mốc 0,3 giây thì trên máy chậm, hai lần tìm cách nhau 0,5 giây, khung sẽ chớp tắt liên tục.
   */
  active(t) {
    return this.tracks.filter((k) => k.hits >= this.minHits && (k.seen === this.lastUpdate || t - k.seen < 0.3));
  }
}
