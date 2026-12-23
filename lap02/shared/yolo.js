// Phần trước và sau model của YOLO11n. Không phụ thuộc ONNX Runtime.

export const SIZE = 640;
const CONF = 0.25, IOU = 0.45, MAX_DET = 100;   // giống lúc export bản có NMS trong graph

// ---------- Pre: hình bất kỳ -> Float32Array [1, 3, 640, 640] ----------

let ctx = null;
const input = new Float32Array(3 * SIZE * SIZE);   // dùng lại, tránh cấp phát 4,9 MB mỗi frame

/** Trả về input và thông số letterbox để đổi tọa độ box về hình gốc. */
export function preprocess(frame) {
  ctx ??= new OffscreenCanvas(SIZE, SIZE).getContext('2d', { willReadFrequently: true });
  const w = frame.displayWidth, h = frame.displayHeight;

  // Letterbox: thu nhỏ giữ tỷ lệ, phần thừa tô xám 114 như lúc YOLO được huấn luyện.
  const scale = Math.min(SIZE / w, SIZE / h);
  const dw = Math.round(w * scale), dh = Math.round(h * scale);
  const dx = (SIZE - dw) >> 1, dy = (SIZE - dh) >> 1;
  ctx.fillStyle = 'rgb(114,114,114)';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.drawImage(frame, dx, dy, dw, dh);

  // Canvas cho RGBARGBA... (HWC), model cần RRR...GGG...BBB... (CHW), giá trị 0..1.
  const px = ctx.getImageData(0, 0, SIZE, SIZE).data;
  const n = SIZE * SIZE;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    input[i] = px[p] / 255;
    input[i + n] = px[p + 1] / 255;
    input[i + 2 * n] = px[p + 2] / 255;
  }
  return { input, box: { scale, dx, dy } };
}

// ---------- Post ----------

/** Bản không NMS. data: [1, 84, 8400] = 4 tọa độ (cx, cy, w, h) + 80 điểm lớp, cho 8400 ứng viên. */
export function decodeRaw(data, box, conf = CONF) {
  const N = 8400, CLASSES = 80;
  const found = [];
  for (let i = 0; i < N; i++) {
    let best = conf, cls = -1;
    for (let c = 0; c < CLASSES; c++) {
      const s = data[(4 + c) * N + i];
      if (s > best) { best = s; cls = c; }
    }
    if (cls < 0) continue;
    const cx = data[i], cy = data[N + i], w = data[2 * N + i], h = data[3 * N + i];
    found.push({ x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2, score: best, cls });
  }
  return nms(found).map((d) => toSource(d, box));
}

/** Bản có NMS trong graph. data: [1, 100, 6] = (x1, y1, x2, y2, score, cls), dòng thừa toàn số 0. */
export function decodeNms(data, box) {
  const out = [];
  for (let i = 0; i < data.length; i += 6) {
    if (data[i + 4] < CONF) continue;
    const [x1, y1, x2, y2, score, cls] = data.subarray(i, i + 6);
    out.push(toSource({ x1, y1, x2, y2, score, cls }, box));
  }
  return out;
}

/** NMS: xét từ điểm cao xuống, bỏ box cùng lớp chồng quá nhiều lên box đã giữ. */
export function nms(boxes) {
  boxes.sort((a, b) => b.score - a.score);
  const kept = [];
  for (const b of boxes) {
    if (kept.length >= MAX_DET) break;
    if (kept.every((k) => k.cls !== b.cls || iou(k, b) <= IOU)) kept.push(b);
  }
  return kept;
}

export function iou(a, b) {
  const w = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
  const h = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  return inter / ((a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - inter);
}

function toSource(d, { scale, dx, dy }) {
  return {
    ...d,
    x1: (d.x1 - dx) / scale, y1: (d.y1 - dy) / scale,
    x2: (d.x2 - dx) / scale, y2: (d.y2 - dy) / scale,
  };
}

// ---------- Vẽ ----------

export const NAMES = ('person,bicycle,car,motorcycle,airplane,bus,train,truck,boat,traffic light,fire hydrant,stop sign,' +
  'parking meter,bench,bird,cat,dog,horse,sheep,cow,elephant,bear,zebra,giraffe,backpack,umbrella,handbag,tie,' +
  'suitcase,frisbee,skis,snowboard,sports ball,kite,baseball bat,baseball glove,skateboard,surfboard,tennis racket,' +
  'bottle,wine glass,cup,fork,knife,spoon,bowl,banana,apple,sandwich,orange,broccoli,carrot,hot dog,pizza,donut,' +
  'cake,chair,couch,potted plant,bed,dining table,toilet,tv,laptop,mouse,remote,keyboard,cell phone,microwave,oven,' +
  'toaster,sink,refrigerator,book,clock,vase,scissors,teddy bear,hair drier,toothbrush').split(',');

const defaultLabel = (b) => `${NAMES[b.cls]} ${(b.score * 100).toFixed(0)}%`;
const defaultHue = (b) => b.cls * 47 + 140;

export function drawBoxes(canvas, boxes, width, height, labelOf = defaultLabel, hueOf = defaultHue) {
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const c = canvas.getContext('2d');
  c.clearRect(0, 0, width, height);
  c.lineWidth = 3;
  c.font = '20px system-ui';
  for (const b of boxes) {
    const label = labelOf(b);
    const top = Math.max(24, b.y1);
    c.strokeStyle = c.fillStyle = `hsl(${hueOf(b) % 360} 90% 38%)`;
    c.strokeRect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1);
    c.fillRect(b.x1, top - 24, c.measureText(label).width + 10, 24);
    c.fillStyle = '#fff';
    c.fillText(label, b.x1 + 5, top - 6);
  }
}
