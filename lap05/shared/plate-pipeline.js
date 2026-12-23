// Nhánh B: tìm xe -> bám theo -> tìm biển trong vùng xe -> đọc chữ -> bỏ phiếu qua nhiều frame.
import { Model } from '../../lap04/shared/model.js';
import { PlateReader } from '../../lap04/shared/plate-reader.js';
import { Tracker } from './tracker.js';
import { PlateVoter } from './vote.js';
import { pickJobs } from './budget.js';
import { decodeRaw, NAMES } from '../../lap02/shared/yolo.js';

const VEHICLES = new Set([2, 3, 5, 7]);           // số thứ tự lớp trong COCO: car, motorcycle, bus, truck

export class PlatePipeline {
  static async create(ep, options) {
    const p = new PlatePipeline();
    p.options = {
      // 'road': camera đường phố, tìm xe trước rồi tìm biển trong từng xe.
      // 'gate': camera cổng gửi xe, biển đã to sẵn nên tìm thẳng trên cả khung hình, bỏ qua bước tìm xe.
      mode: 'road',
      detectEvery: 2,
      budget: 2,
      minPlate: 40,         // biển hẹp hơn 40 px thì mắt người cũng khó đọc
      ...options,
    };
    p.road = p.options.mode === 'road';
    if (p.road) p.vehicles = await Model.load('/models/yolo11n.onnx', ep, { size: 640 });
    p.reader = await PlateReader.load(ep);
    p.tracker = new Tracker({ high: p.road ? 0.4 : 0.6 });
    p.frameIndex = 0;
    return p;
  }

  detect(frame) {
    if (!this.road) return this.reader.findAll(frame);
    return this.vehicles.runFrame(frame, (out, box) =>
      decodeRaw(out.output0.data, box, 0.15).filter((d) => VEHICLES.has(d.cls)));
  }

  async process(frame, t) {
    const t0 = performance.now();
    const fresh = this.frameIndex++ % this.options.detectEvery === 0;
    const tracks = fresh ? this.tracker.update(await this.detect(frame), t) : this.tracker.predict(t);
    const t1 = performance.now();

    const jobs = [];
    if (fresh) {
      for (const track of tracks) {
        const { data, det } = track;
        data.voter ??= new PlateVoter();
        data.vote ??= data.voter.result();
        // Đã chắc chắn thì thôi, không đọc nữa. Mới thử mà không thấy biển thì chờ 0,3 giây hãy thử lại.
        if (track.seen !== t || data.vote.sure || t < (data.retryAt ?? 0)) continue;
        jobs.push({ track, urgent: data.vote.reads === 0, value: (det.x2 - det.x1) * (det.y2 - det.y1) });
      }
    }
    const picked = pickJobs(jobs, this.options.budget);
    const thumbs = [];
    for (const { track } of picked) {
      const { data, det } = track;
      const plate = this.road ? await this.reader.findIn(frame, det) : det;
      if (!plate || plate.x2 - plate.x1 < this.options.minPlate) {
        data.retryAt = t + 0.3;
        continue;
      }
      data.vote = data.voter.add(await this.reader.read(frame, plate));
      if (data.vote.sure) {
        data.doneAt = t;
        thumbs.push({ id: track.id, text: data.vote.text, image: await createImageBitmap(this.reader.lastCrop) });
      }
    }

    return {
      tracks: tracks.map((k) => this.describe(k)), thumbs,
      detectMs: t1 - t0, stage2Ms: performance.now() - t1,
      stage2Runs: picked.length, waiting: jobs.length - picked.length,
    };
  }

  describe({ id, box, det, born, data }) {
    const vote = data.vote;
    return {
      id, ...box, cls: det.cls, className: this.road ? NAMES[det.cls] : 'plate', score: det.score,
      ready: !!vote?.sure, plate: vote?.text || null, plateSure: !!vote?.sure, reads: vote?.reads ?? 0,
      waitS: data.doneAt === undefined ? null : data.doneAt - born,
    };
  }
}
