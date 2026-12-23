import { cosine, meanAveragePrecision } from '../shared/metrics.js';
import { addRow } from '/lap02/shared/bench.js';

const $ = (id) => document.getElementById(id);
const VARIANTS = {
  yolo: ['yolo11n', 'yolo11n-fp16', 'yolo11n-int8', 'yolo11n-int8-naive'],
  sface: ['sface', 'sface-fp16', 'sface-int8'],
};
const BACKENDS = ['webgpu', 'wasm'];

$('go').onclick = async () => {
  $('go').disabled = true;
  $('yolo').replaceChildren();
  $('sface').replaceChildren();
  try {
    $('status').textContent = 'Đang tải ảnh...';
    const labels = await getJson('/models/eval/labels.json');
    const truths = Object.values(labels).map((rows) => rows.map(([cls, x1, y1, x2, y2]) => ({ cls, x1, y1, x2, y2 })));
    const images = {
      yolo: await getBlobs(Object.keys(labels).map((n) => `/models/eval/images/${n}`)),
      sface: await getBlobs((await getJson('/models/eval/faces.json')).map((n) => `/models/eval/faces/${n}`)),
    };

    for (const kind of ['yolo', 'sface']) {
      let reference = null;                       // embedding của bản FP32, làm mốc so sánh
      for (const name of VARIANTS[kind]) {
        const cells = { mb: '-', fps: [], score: [] };
        for (const ep of BACKENDS) {
          $('status').textContent = `${name} trên ${ep}...`;
          try {
            const r = await evaluate({ url: `/models/${name}.onnx`, kind, ep, images: images[kind] });
            cells.mb = (r.bytes / 1e6).toFixed(1);
            cells.fps.push((1000 / r.ms).toFixed(1));
            if (!r.complete) {
              cells.score.push('quá chậm, bỏ qua');
            } else if (kind === 'yolo') {
              cells.score.push(meanAveragePrecision(r.outputs, truths).toFixed(3));
            } else {
              reference ??= r.outputs;
              const sims = r.outputs.map((v, i) => cosine(v, reference[i]));
              cells.score.push(`${(sims.reduce((a, b) => a + b) / sims.length).toFixed(4)} (${Math.min(...sims).toFixed(4)})`);
            }
          } catch (err) {
            console.warn(name, ep, err);
            cells.fps.push('lỗi');
            cells.score.push('-');
          }
        }
        addRow($(kind), [name, cells.mb, ...cells.fps, ...cells.score]);
      }
    }
    $('status').textContent = 'Xong';
  } catch (err) {
    $('status').textContent = `Lỗi: ${err.message}. Đã chạy scripts/setup.sh chưa?`;
  } finally {
    $('go').disabled = false;
  }
};

function evaluate(job) {
  const worker = new Worker('worker.js', { type: 'module' });
  return new Promise((resolve, reject) => {
    worker.onerror = (e) => reject(new Error(e.message || 'Worker không nạp được'));
    worker.onmessage = ({ data }) => (data.error ? reject(new Error(data.error)) : resolve(data.result));
    worker.postMessage(job);
  }).finally(() => worker.terminate());           // trả lại hết bộ nhớ trước khi đo model kế tiếp
}

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Thiếu ${url}`);
  return res.json();
}
const getBlobs = (urls) => Promise.all(urls.map(async (u) => (await fetch(u)).blob()));
