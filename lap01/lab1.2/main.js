import { processFrame } from './work.js';
import { runBench } from './bench.js';
import { playWebRTC } from '../lab1.1/webrtc.js';
import { openSource } from '../lab1.1/source.js';

const $ = (id) => document.getElementById(id);
const video = $('video');

// willReadFrequently: canvas nằm ở RAM, getImageData khỏi phải kéo pixel từ GPU về.
const mainCtx = $('mainCanvas').getContext('2d', { willReadFrequently: true });

const worker = new Worker('worker.js', { type: 'module' });
const offscreen = $('workerCanvas').transferControlToOffscreen();
worker.postMessage({ type: 'init', canvas: offscreen }, [offscreen]);

let mode = 'off';
const workMs = () => Number($('work').value);

// ---------- Nhận frame từ video ----------

let lastPresented = null;

function onVideoFrame(_now, meta) {
  // Đăng ký lại ngay đầu hàm để không lỡ frame kế tiếp.
  video.requestVideoFrameCallback(onVideoFrame);

  // presentedFrames là bộ đếm của trình duyệt. Nhảy quá 1 đơn vị = có frame đã hiện
  // mà callback không kịp chạy, tức Main Thread đang nghẽn.
  if (lastPresented !== null) stat.presented += Math.max(0, meta.presentedFrames - lastPresented);
  lastPresented = meta.presentedFrames;
  if (meta.processingDuration !== undefined) stat.decode.push(meta.processingDuration * 1000);

  if (mode === 'main') {
    recordDone(processFrame(mainCtx, video, workMs()));   // chặn Main Thread tới khi xong
  } else if (mode === 'worker') {
    offerToWorker(new VideoFrame(video));                 // chỉ tạo tham chiếu, không đọc pixel
  }
}
video.requestVideoFrameCallback(onVideoFrame);

// ---------- Chuyển frame cho Worker: "frame mới nhất thắng" ----------
// Xử lý 40 ms mà frame tới mỗi 33 ms, nên nếu xếp hàng thì hàng đợi (và độ trễ, và RAM)
// tăng mãi. Ta chỉ giữ đúng 1 frame chờ; frame mới tới thì vứt frame chờ cũ.

let workerBusy = false;
let pending = null;

function offerToWorker(frame) {
  if (workerBusy) {
    pending?.close();   // frame bị bỏ cũng phải close()
    pending = frame;
    return;
  }
  workerBusy = true;
  // Tham số thứ 2 là danh sách transfer: quyền sở hữu sang Worker, không copy pixel.
  worker.postMessage({ type: 'frame', frame, workMs: workMs() }, [frame]);
}

worker.addEventListener('message', ({ data }) => {
  if (data.type !== 'done') return;
  workerBusy = false;
  if (mode === 'worker') recordDone(data.timing);
  if (pending) {
    const next = pending;
    pending = null;
    if (mode === 'worker') offerToWorker(next); else next.close();
  }
});

// ---------- Đo độ mượt của UI ----------

let lastRaf = performance.now();
function tick(now) {
  stat.raf++;
  stat.maxGap = Math.max(stat.maxGap, now - lastRaf);
  lastRaf = now;
  // Cố ý chạy bằng JS trên Main Thread: thread nghẽn là bóng giật.
  const range = $('ball').parentElement.clientWidth - 40;
  $('ball').style.transform = `translateX(${(Math.sin(now / 600) + 1) / 2 * range}px)`;
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// ---------- HUD, cập nhật mỗi giây ----------

let stat = newStat();
function newStat() {
  return { since: performance.now(), presented: 0, done: 0, raf: 0, maxGap: 0, decode: [], pre: [], infer: [], post: [] };
}
function recordDone(timing) {
  stat.done++;
  stat.pre.push(timing.pre);
  stat.infer.push(timing.infer);
  stat.post.push(timing.post);
}
setInterval(() => {
  const s = stat;
  stat = newStat();
  const sec = (performance.now() - s.since) / 1000;
  const avg = (a) => (a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : '-');
  const ram = performance.memory ? (performance.memory.usedJSHeapSize / 1048576).toFixed(0) + ' MB' : 'n/a';
  const dropped = mode === 'off' ? 0 : Math.max(0, s.presented - s.done);
  $('hud').textContent =
    `Decode ${avg(s.decode)} ms | Pre ${avg(s.pre)} ms | Infer ${avg(s.infer)} ms | Post ${avg(s.post)} ms | ` +
    `FPS ${(s.done / sec).toFixed(1)} | JS heap ${ram}\n` +
    `Video ${(s.presented / sec).toFixed(1)} FPS | Bỏ ${(dropped / sec).toFixed(1)} frame/s | ` +
    `UI ${(s.raf / sec).toFixed(0)} FPS | Khựng lâu nhất ${s.maxGap.toFixed(0)} ms`;
}, 1000);

// ---------- Điều khiển ----------

for (const radio of document.querySelectorAll('input[name=mode]')) {
  radio.onchange = () => { mode = radio.value; stat = newStat(); };
}
// Đổi nguồn: phần nhận frame ở trên không cần biết hình đến từ file hay từ camera.
let stopLive = null;
function useFile() {
  stopLive?.();
  stopLive = null;
  video.load();   // srcObject đã null nên quay về src="sample.mp4"
  $('source').textContent = 'Nguồn: file mẫu';
}
$('file').onclick = useFile;
$('live').onclick = async () => {
  $('live').disabled = $('file').disabled = true;
  try {
    const source = await openSource($('url').value);
    useFile();
    $('source').textContent = 'Đang nối...';
    stopLive = await playWebRTC(video, source);
    $('source').textContent = 'Nguồn: RTSP qua WebRTC';
  } catch (err) {
    useFile();
    $('source').textContent = `Lỗi: ${err.message}`;
  } finally {
    $('live').disabled = $('file').disabled = false;
  }
};

$('bench').onclick = async () => {
  $('bench').disabled = true;
  $('benchOut').textContent = 'Đang đo...';
  try {
    $('benchOut').textContent = await runBench(worker);
  } finally {
    $('bench').disabled = false;
  }
};
