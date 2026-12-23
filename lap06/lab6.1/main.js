import { Camera } from '../shared/camera.js';
import { Engine } from '../shared/engine.js';
import { RoundRobin } from '../shared/round-robin.js';
import { drawBoxes, NAMES } from '/lap02/shared/yolo.js';

const $ = (id) => document.getElementById(id);
const DEFAULTS = ['/models/sample.mp4', '/models/samples/crowd.mp4', '/models/samples/apollo11.mp4', '/models/samples/plates.mp4'];

// ---------- Dựng 4 ô hình ----------

const cells = DEFAULTS.map((source, i) => {
  const input = Object.assign(document.createElement('input'), { placeholder: `Camera ${i + 1}: rtsp://... (trống = video mẫu)` });
  $('sources').append(input);
  const cell = document.createElement('div');
  const title = document.createElement('div');
  const stage = Object.assign(document.createElement('div'), { className: 'stage' });
  const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true });
  const overlay = document.createElement('canvas');
  stage.append(video, overlay);
  cell.append(title, stage);
  $('wall').append(cell);
  return { input, title, video, overlay, source, state: '', runs: 0 };
});

// ---------- Vòng đời ----------

let system = null;

function start() {
  if (system) return;
  const me = system = { startedAt: performance.now(), open: { frames: 0, tensors: 0 }, ms: [], history: [], engineState: '' };
  me.engine = new Engine({
    url: new URL('worker.js', import.meta.url),
    onState: (text) => { me.engineState = text; if (text === 'đang chạy') sendLeak(); },
  });
  me.cameras = cells.map((cell, i) => {
    const camera = new Camera({
      id: i, video: cell.video, source: cell.input.value.trim() || cell.source, onState: (text) => { cell.state = text; },
    });
    camera.start();
    return camera;
  });
  me.engine.start();
  dispatch(me);
  keepScreenOn();
}

function stop() {
  if (!system) return;
  system.cameras.forEach((c) => c.stop());
  system.engine.stop();
  system = null;
  wakeLock?.release();
  wakeLock = null;
  $('hud').textContent = 'Đã dừng';
}

/** Vòng điều phối: mỗi lúc chỉ có MỘT frame nằm trong Worker, nên không bao giờ dồn hàng đợi. */
async function dispatch(me) {
  const turns = new RoundRobin(me.cameras.length, 100);        // tối đa 10 FPS mỗi camera
  while (system === me) {
    const i = me.engine.client ? turns.next((n) => me.cameras[n].fresh, performance.now()) : -1;
    const frame = i >= 0 ? me.cameras[i].take() : null;
    if (!frame) {
      await new Promise((r) => setTimeout(r, 5));
      continue;
    }
    const { displayWidth: w, displayHeight: h } = frame;
    const r = await me.engine.call('detect', { frame, camera: i, t: performance.now() / 1000 }, [frame]);
    if (!r || system !== me) continue;
    cells[i].runs++;
    me.ms.push(r.ms);
    me.open = r.open;
    drawBoxes(cells[i].overlay, r.tracks, w, h, (k) => `#${k.id} ${NAMES[k.cls]}`, (k) => k.id * 67 + 200);
  }
}

// ---------- Giữ màn hình luôn sáng ----------

let wakeLock = null;
async function keepScreenOn() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* pin yếu hoặc tab ẩn: bỏ qua */ }
}
// Trình duyệt tự nhả khóa khi tab bị ẩn, nên quay lại thì phải xin lại.
document.addEventListener('visibilitychange', () => { if (!document.hidden && system) keepScreenOn(); });

// ---------- Số liệu ----------

setInterval(() => {
  if (!system) return;
  const { ms, open, engine, cameras, startedAt, engineState, history } = system;
  const total = cells.reduce((s, c) => s + c.runs, 0) / 2;
  cells.forEach((c, i) => {
    c.title.textContent = `Camera ${i + 1}: ${c.state} | AI ${(c.runs / 2).toFixed(1)} FPS | nối lại ${Math.max(0, cameras[i].reconnects)} lần`;
    c.runs = 0;
  });
  const avg = ms.length ? (ms.reduce((a, b) => a + b, 0) / ms.length).toFixed(0) : '-';
  const last = history.at(-1);
  $('hud').textContent =
    `Đã chạy ${formatTime(performance.now() - startedAt)} | Model: ${engineState} | khởi động lại ${Math.max(0, engine.restarts)} lần\n` +
    `Tổng ${total.toFixed(1)} FPS, ${avg} ms/frame | VideoFrame đang mở: ${open.frames} | Tensor GPU đang mở: ${open.tensors}\n` +
    `RAM của trang (JS + WASM, chưa gồm GPU): ${last ? `${last.ram.toFixed(0)} MB` : 'đang đo...'}`;
  system.ms = [];
}, 2000);

// performance.memory chỉ thấy bộ nhớ JS của Main Thread. API này đếm cả Worker, nhưng cần COOP/COEP,
// và phải chờ bộ dọn rác chạy nên trả lời chậm: vì vậy tự gọi lại sau mỗi lần có kết quả.
async function watchMemory() {
  for (;;) {
    const me = system;
    if (me && performance.measureUserAgentSpecificMemory) {
      try {
        const { bytes } = await performance.measureUserAgentSpecificMemory();
        me.history.push({ t: (performance.now() - me.startedAt) / 1000, ram: bytes / 1e6, tensors: me.open.tensors });
        if (system === me) drawChart(me.history);
      } catch (err) { console.warn('Không đo được RAM:', err.message); }
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
}
watchMemory();

function drawChart(history) {
  const { width: W, height: H } = $('chart'), c = $('chart').getContext('2d');
  const maxT = Math.max(60, history.at(-1).t), maxRam = Math.max(200, ...history.map((p) => p.ram)) * 1.15;
  c.clearRect(0, 0, W, H);
  c.strokeStyle = '#4a7bd0';
  c.lineWidth = 2;
  c.beginPath();
  for (const p of history) c.lineTo(p.t / maxT * W, H - p.ram / maxRam * H);
  c.stroke();
  c.fillStyle = '#333';
  c.font = '14px system-ui';
  c.fillText(`RAM theo thời gian: khung cao ${maxRam.toFixed(0)} MB, rộng ${formatTime(maxT * 1000)}`, 8, 18);
}

const formatTime = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

// ---------- Nút bấm ----------

const sendLeak = () => system?.engine.call('setLeak', { frames: $('leakFrames').checked, tensors: $('leakTensors').checked });
$('leakFrames').onchange = $('leakTensors').onchange = sendLeak;
$('start').onclick = start;
$('stop').onclick = stop;
$('full').onclick = () => $('wall').requestFullscreen();
$('killCam').onclick = () => cells[0].video.pause();            // camera đứng hình mà không báo lỗi gì
$('killGpu').onclick = () => system?.engine.call('killGpu');
