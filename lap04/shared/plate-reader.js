// Đọc biển số từ một khung hình: tìm biển (model có sẵn) rồi đọc chữ (model tự huấn luyện ở Lab 4.2).
import { Model, Cropper } from './model.js';
import { letterbox } from '../../lap03/shared/letterbox.js';

const FIND = 384;                                 // input của model tìm biển: 384x384
const READ = { width: 192, height: 96 };          // input của model đọc chữ
const CHARS = '0123456789ABCDEFGHKLMNPRSTUVXYZ';  // PHẢI giống CHARS trong plate/synth.py

export class PlateReader {
  static async load(ep, ocrUrl = '/models/plate-ocr.onnx') {
    const r = new PlateReader();
    r.finder = await Model.load('/models/lpdet.onnx', ep, { size: FIND });
    r.ocr = await Model.load(ocrUrl, ep);
    r.findCrop = new Cropper(FIND, FIND);
    r.readCrop = new Cropper(READ.width, READ.height);
    return r;
  }

  /** Tìm mọi biển số trên cả khung hình. */
  findAll(frame) { return this.finder.runFrame(frame, decodePlates); }

  /**
   * Tìm biển rõ nhất trong một vùng, vd vùng chứa chiếc xe. Vùng được phóng cho vừa 384x384, nên biển
   * chỉ rộng vài chục pixel trên khung hình gốc vẫn đủ to để model thấy.
   */
  async findIn(frame, area) {
    const { scale, dx, dy } = letterbox(area.x2 - area.x1, area.y2 - area.y1, FIND);
    const input = this.findCrop.take(frame, [scale, 0, 0, scale, dx - area.x1 * scale, dy - area.y1 * scale]);
    const box = { scale, dx: dx - area.x1 * scale, dy: dy - area.y1 * scale };
    const found = await this.finder.runCrop(input, FIND, FIND, (out) => decodePlates(out, box));
    return found.sort((a, b) => b.score - a.score)[0];
  }

  /** Trả về [{ char, score }], từ trái sang phải, dòng trên trước dòng dưới sau. */
  read(frame, plate) {
    const pad = 0.04 * (plate.x2 - plate.x1);     // lấy rộng ra một chút, lỡ box cắt sát mất chữ
    const sx = READ.width / (plate.x2 - plate.x1 + 2 * pad), sy = READ.height / (plate.y2 - plate.y1 + 2 * pad);
    // Biển vuông hay dài đều bị kéo về 192x96. Méo không sao, miễn là lúc huấn luyện cũng méo y như vậy.
    const input = this.readCrop.take(frame, [sx, 0, 0, sy, -(plate.x1 - pad) * sx, -(plate.y1 - pad) * sy]);
    return this.ocr.runCrop(input, READ.width, READ.height, (out) => decodeText(out.logits.data));
  }

  /** Ảnh biển vừa đưa vào model, để hiện lên trang cho dễ kiểm tra. */
  get lastCrop() { return this.readCrop.canvas; }
}

/** Model tìm biển đã có NMS bên trong. Mỗi dòng: [ảnh, x1, y1, x2, y2, lớp, điểm]. */
function decodePlates(outputs, { scale, dx, dy }) {
  const d = outputs.output0.data, list = [];
  for (let i = 0; i < d.length; i += 7) {
    if (d[i + 6] < 0.4) continue;
    list.push({
      x1: (d[i + 1] - dx) / scale, y1: (d[i + 2] - dy) / scale,
      x2: (d[i + 3] - dx) / scale, y2: (d[i + 4] - dy) / scale, score: d[i + 6], cls: 0,
    });
  }
  return list;
}

/** 9 vị trí, mỗi vị trí 32 điểm (31 ký tự + "trống"). Lấy ký tự cao điểm nhất, bỏ các ô trống. */
export function decodeText(logits) {
  const classes = CHARS.length + 1, chars = [];
  for (let start = 0; start < logits.length; start += classes) {
    const row = logits.subarray(start, start + classes);
    const top = Math.max(...row);
    const best = row.indexOf(top);
    if (best === CHARS.length) continue;
    const score = 1 / row.reduce((s, v) => s + Math.exp(v - top), 0);     // softmax: đổi điểm ra xác suất
    chars.push({ char: CHARS[best], score });
  }
  return chars;
}
