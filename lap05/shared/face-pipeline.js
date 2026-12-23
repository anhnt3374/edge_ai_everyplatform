// Nhánh A: tìm mặt -> bám theo -> chỉ nhận dạng khi cần -> so với danh sách người quen.
import { Model, Cropper } from '../../lap04/shared/model.js';
import { Tracker } from './tracker.js';
import { decodeYunet, YUNET_SIZE } from './yunet.js';
import { similarityTransform, FACE_SIZE } from './align.js';
import { findBest, loadPeople, normalize } from './gallery.js';
import { pickJobs } from './budget.js';

export class FacePipeline {
  static async create(ep, options) {
    const p = new FacePipeline();
    p.options = {
      detectEvery: 2,       // chỉ tìm mặt mỗi 2 frame, frame còn lại để Kalman đoán
      budget: Infinity,     // số khuôn mặt tối đa được nhận dạng trong 1 frame (Lab 5.2)
      minFace: 40,          // mặt nhỏ hơn 40 px thì nhận dạng không đáng tin
      threshold: 0.4,       // cosine từ mức này mới coi là cùng một người
      ...options,
    };
    p.detector = await Model.load('/models/yunet.onnx', ep, { size: YUNET_SIZE, bgr: true, scale: 255 });
    p.embedder = await Model.load('/models/sface.onnx', ep);
    p.cropper = new Cropper(FACE_SIZE, FACE_SIZE);
    p.tracker = new Tracker({ high: 0.6 });
    p.frameIndex = 0;
    await p.reload();
    return p;
  }

  async reload() {
    this.people = await loadPeople();
    // Danh sách đổi thì so lại, nhưng không cần chạy lại model vì vector đã có sẵn.
    for (const { data } of this.tracker.tracks) if (data.vector) data.match = findBest(data.vector, this.people);
  }

  detect(frame) { return this.detector.runFrame(frame, decodeYunet); }

  /** Khuôn mặt -> vector 128 số. source: VideoFrame hoặc ảnh. */
  embed(source, face) {
    const input = this.cropper.take(source, similarityTransform(face.landmarks), { scale: 255 });
    return this.embedder.runCrop(input, FACE_SIZE, FACE_SIZE, (out) => normalize(out.fc1.data));
  }

  /** t: giây. */
  async process(frame, t) {
    const t0 = performance.now();
    const fresh = this.frameIndex++ % this.options.detectEvery === 0;
    const tracks = fresh ? this.tracker.update(await this.detect(frame), t) : this.tracker.predict(t);
    const t1 = performance.now();

    // Chỉ nhận dạng khi (1) người mới, hoặc (2) thấy rõ mặt hơn hẳn lần trước.
    // Nhờ vậy một người đứng yên cả phút chỉ tốn 1 hoặc 2 lần chạy model.
    const jobs = [];
    if (fresh) {
      for (const track of tracks) {
        if (track.seen !== t || track.det.x2 - track.det.x1 < this.options.minFace) continue;
        const value = quality(track.det);
        const urgent = !track.data.vector;
        if (urgent || value > track.data.quality * 1.3) jobs.push({ track, urgent, value });
      }
    }
    const waiting = jobs.length;
    const picked = pickJobs(jobs, this.options.budget);
    for (const { track, value } of picked) {
      const { data } = track;
      data.vector = await this.embed(frame, track.det);
      data.quality = value;
      data.runs = (data.runs ?? 0) + 1;
      data.match = findBest(data.vector, this.people);
      data.identifiedAt ??= t;
    }

    return {
      tracks: tracks.map((k) => this.describe(k)),
      detectMs: t1 - t0, stage2Ms: performance.now() - t1,
      stage2Runs: picked.length, waiting: waiting - picked.length,
    };
  }

  describe({ id, box, det, born, data }) {
    const known = data.match?.score >= this.options.threshold;
    return {
      id, ...box, cls: 0, className: 'face', score: det.score,
      ready: !!data.vector, runs: data.runs ?? 0,
      identity: known ? data.match.name : null, similarity: data.match?.name ? data.match.score : null,
      waitS: data.identifiedAt === undefined ? null : data.identifiedAt - born,
    };
  }
}

/** Ước lượng ảnh mặt tốt cỡ nào mà không cần chạy thêm model: to, rõ, và nhìn thẳng. */
export function quality({ x1, x2, score, landmarks: [eyeA, eyeB, nose] }) {
  const left = Math.abs(nose[0] - eyeA[0]), right = Math.abs(eyeB[0] - nose[0]);
  const frontal = Math.min(left, right) / Math.max(left, right, 1e-6);   // quay ngang thì mũi lệch về một mắt
  return Math.min(1, (x2 - x1) / FACE_SIZE) * score * (0.5 + 0.5 * frontal);
}
