import { Detector } from '../shared/detector.js';
import { iou } from '../shared/yolo.js';
import { fetchBuffer, loadTestImage, measure, addRow } from '../shared/bench.js';

const $ = (id) => document.getElementById(id);
const MODELS = [
  { name: 'NMS bằng JS', url: '/models/yolo11n.onnx', nms: false },
  { name: 'NMS trong graph', url: '/models/yolo11n-nms.onnx', nms: true },
];
const PROFILE_RUNS = 3, ROUNDS = 30;

$('go').onclick = async () => {
  $('go').disabled = true;
  for (const id of ['placement', 'compare', 'cpuNodes', 'agree']) $(id).replaceChildren();
  try {
    const image = await loadTestImage();
    for (const m of MODELS) m.buffer = await fetchBuffer(m.url);

    for (const m of MODELS) await showPlacement(m, image);

    // Đo ở session KHÁC, không bật profiler, vì profiler làm chậm từng node.
    const results = [];
    for (const ep of ['webgpu', 'wasm']) {
      for (const m of MODELS) {
        $('status').textContent = `Đo ${ep}, ${m.name}...`;
        const d = await Detector.create({ ep, threads: 4, nms: m.nms, model: m.buffer });
        try {
          const r = await measure(d, image, ROUNDS);
          addRow($('compare'), [`${ep}: ${m.name}`, r.infer.toFixed(1), r.post.toFixed(1), (r.infer + r.post).toFixed(1), r.boxes.length]);
          results.push(r.boxes);
        } finally {
          d.dispose();
        }
      }
    }
    // Nhanh hơn mà ra kết quả khác thì không tính: kiểm tra hai cách có khớp nhau không.
    const [js, graph] = results;
    const matched = js.filter((a) => graph.some((b) => a.cls === b.cls && iou(a, b) > 0.9)).length;
    $('agree').textContent = `Đối chiếu trên WebGPU: ${matched}/${js.length} vật thể của NMS JS khớp với NMS trong graph (${graph.length} vật thể).`;
    $('status').textContent = 'Xong';
  } catch (err) {
    $('status').textContent = `Lỗi: ${err.message}`;
  } finally {
    $('go').disabled = false;
  }
};

async function showPlacement(m, image) {
  $('status').textContent = `Profile ${m.name}...`;
  const d = await Detector.create({ ep: 'webgpu', nms: m.nms, profile: true, model: m.buffer });
  let events;
  try {
    for (let i = 0; i < PROFILE_RUNS; i++) await d.detect(new VideoFrame(image, { timestamp: 0 }));
    events = await d.endProfile();
  } finally {
    d.dispose();
  }

  // Profiler ghi mỗi node một lần cho mỗi lượt chạy. Gộp theo tên, cộng cả lượt chạy nháp.
  const nodes = new Map();
  for (const e of events) {
    const n = nodes.get(e.name) ?? { ...e, us: 0 };
    n.us += e.us;
    nodes.set(e.name, n);
  }
  const all = [...nodes.values()];
  const isCopy = (n) => /^Memcpy/.test(n.op);
  const cpu = all.filter((n) => !n.onGpu && !isCopy(n));
  addRow($('placement'), [m.name, all.filter((n) => n.onGpu && !isCopy(n)).length, cpu.length, all.filter(isCopy).length]);

  const runs = PROFILE_RUNS + 1;
  const list = cpu.sort((a, b) => b.us - a.us)
    .map((n) => `  ${n.op.padEnd(20)} ${(n.us / runs / 1000).toFixed(2).padStart(7)} ms  ${n.name}`);
  $('cpuNodes').textContent += `${m.name}: ${list.length ? 'các node chạy trên CPU (ms mỗi lượt)' : 'không có node nào trên CPU'}\n${list.join('\n')}\n\n`;
}
