import { Detector } from '../shared/detector.js';
import { drawBoxes } from '../shared/yolo.js';
import { fetchBuffer, loadTestImage, measure, addRow } from '../shared/bench.js';
import { playWebRTC } from '../shared/webrtc.js';
import { openSource } from '../shared/source.js';
import { runLive, openFile } from '../shared/live.js';

const $ = (id) => document.getElementById(id);
const video = $('video');
const MODEL = '/models/yolo11n.onnx';

// 4 thread: thêm nữa thường không nhanh hơn, vì các nhân phải chờ nhau và giành CPU với trình duyệt.
const THREADS = Math.min(4, navigator.hardwareConcurrency);
const CONFIGS = [
  { name: 'WASM 1 thread', ep: 'wasm', threads: 1 },
  { name: `WASM ${THREADS} thread`, ep: 'wasm', threads: THREADS },
  { name: 'WebGPU', ep: 'webgpu', threads: 1 },
];
CONFIGS.forEach((c, i) => $('config').add(new Option(c.name, i, i === 2, i === 2)));

let modelPromise = null;
const getModel = () => (modelPromise ??= fetchBuffer(MODEL).catch((e) => { modelPromise = null; throw e; }));

// ---------- 1. Benchmark ----------

$('bench').onclick = async () => {
  stop();   // không để nhận diện trực tiếp giành máy trong lúc đo
  $('bench').disabled = $('play').disabled = $('live').disabled = true;
  $('rows').replaceChildren();
  $('markdown').textContent = '';
  try {
    const model = await getModel();
    const image = await loadTestImage();
    const rounds = Number($('rounds').value);
    if (!crossOriginIsolated) $('markdown').textContent += 'CẢNH BÁO: thiếu COOP/COEP, WASM chỉ chạy được 1 thread.\n';

    for (const config of CONFIGS) {
      $('status').textContent = `${config.name}: đang nạp...`;
      let detector;
      try {
        detector = await Detector.create({ ...config, model });
        const r = await measure(detector, image, rounds, (i) => { $('status').textContent = `${config.name}: ${i}/${rounds}`; });
        const cold = (detector.info.createMs + detector.info.warmupMs).toFixed(0);
        const cells = [cold, r.pre.toFixed(1), r.infer.toFixed(1), r.post.toFixed(1), (1000 / r.total).toFixed(1)];
        addRow($('rows'), [config.name, ...cells, r.boxes.length]);
        $('markdown').textContent +=
          `| 2.1 / YOLO11n | FP32 | ${(model.byteLength / 1e6).toFixed(1)} | ${config.name} | 640x640 | ${cells.join(' | ')} | |\n`;
      } catch (err) {
        addRow($('rows'), [config.name, `lỗi: ${err.message}`]);
      } finally {
        detector?.dispose();
      }
    }
    $('status').textContent = 'Xong';
  } catch (err) {
    $('status').textContent = `Lỗi: ${err.message}`;
  } finally {
    $('bench').disabled = $('play').disabled = $('live').disabled = false;
  }
};

// ---------- 2. Nhận diện trực tiếp ----------

let run = null;   // phiên đang chạy

async function start(openVideo) {
  stop();
  const me = run = { closers: [], live: null, runs: [], since: performance.now() };
  // Người dùng có thể bấm Dừng khi đang chờ nạp model: mở xong mà phiên đã đổi thì đóng ngay.
  const keep = (close) => { if (run === me) me.closers.push(close); else close(); return run === me; };
  try {
    $('hud').textContent = 'Đang nạp model...';
    const detector = await Detector.create({ ...CONFIGS[$('config').value], model: await getModel() });
    if (!keep(() => Promise.resolve(me.live?.stop()).finally(() => detector.dispose()))) return;
    $('hud').textContent = 'Đang mở video...';
    if (!keep(await openVideo())) return;

    me.live = runLive(video, async (frame) => {
      const { displayWidth: w, displayHeight: h } = frame;
      const r = await detector.detect(frame);
      me.runs.push(r);
      drawBoxes($('overlay'), r.boxes, w, h);
    }, fail);
  } catch (err) {
    if (run === me) fail(err);
  }
}

function stop() {
  const old = run;
  run = null;
  old?.closers.reverse().forEach((close) => close());
  $('overlay').getContext('2d').clearRect(0, 0, $('overlay').width, $('overlay').height);
  $('hud').textContent = 'Đã dừng';
}
function fail(err) { stop(); $('hud').textContent = `Lỗi: ${err.message}`; }

setInterval(() => {
  if (!run?.live) return;
  const { live: { stats }, runs, since } = run;
  const sec = (performance.now() - since) / 1000;
  const avg = (key) => (runs.length ? (runs.reduce((s, r) => s + r[key], 0) / runs.length).toFixed(1) : '-');
  $('hud').textContent =
    `Pre ${avg('pre')} ms | Infer ${avg('infer')} ms | Post ${avg('post')} ms\n` +
    `Video ${(stats.video / sec).toFixed(0)} FPS | AI ${(stats.done / sec).toFixed(1)} FPS | ${runs.at(-1)?.boxes.length ?? 0} vật thể`;
  Object.assign(run, { runs: [], since: performance.now() });
  stats.video = stats.done = 0;
}, 1000);

$('play').onclick = () => start(() => openFile(video, '/models/sample.mp4'));
$('live').onclick = () => start(async () => {
  const close = await playWebRTC(video, await openSource($('url').value));
  video.play().catch(() => {});
  return close;
});
$('stop').onclick = stop;
