import { Session } from '../shared/session.js';
import { openFile } from '/lap02/shared/live.js';
import { addRow, median } from '/lap02/shared/bench.js';

const $ = (id) => document.getElementById(id);
const SCENES = [['1 người', '/models/samples/one-face.mp4'], ['Đông người', '/models/samples/crowd.mp4']];

$('go').onclick = async () => {
  $('go').disabled = true;
  $('rows').replaceChildren();
  $('charts').replaceChildren();
  const k = Number($('k').value), seconds = Number($('seconds').value);
  try {
    for (const [scene, src] of SCENES) {
      for (const budget of [Infinity, k]) {
        const limit = budget === Infinity ? 'không' : `K = ${budget}`;
        $('status').textContent = `${scene}, giới hạn: ${limit}...`;
        const results = await record(src, budget, seconds);
        report(scene, limit, results, seconds);
      }
    }
    $('status').textContent = 'Xong';
  } catch (err) {
    $('status').textContent = `Lỗi: ${err.message}`;
  } finally {
    $('go').disabled = false;
  }
};

/** Mỗi lần đo dùng một phiên mới, để tracker quên hết người cũ. */
async function record(src, budget, seconds) {
  const results = [];
  let fail;
  const broken = new Promise((_, reject) => { fail = reject; });
  const session = await Session.start({
    kind: 'face', ep: 'webgpu', options: { budget },
    video: $('video'), overlay: $('overlay'), openVideo: () => openFile($('video'), src),
    onResult: (r) => results.push(r), onError: fail,
  });
  try {
    await Promise.race([new Promise((r) => setTimeout(r, seconds * 1000)), broken]);
  } finally {
    session.stop();
  }
  return results;
}

function report(scene, limit, results, seconds) {
  const ms = results.map((r) => r.totalMs);
  const waits = new Map();                          // ID -> thời gian từ lúc xuất hiện tới lúc có tên
  for (const r of results) for (const t of r.tracks) if (t.waitS !== null) waits.set(t.id, t.waitS * 1000);
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  addRow($('rows'), [
    scene, limit, mean(results.map((r) => r.tracks.length)).toFixed(1), (results.length / seconds).toFixed(1),
    median(ms).toFixed(0), Math.max(...ms).toFixed(0), mean([...waits.values()]).toFixed(0),
  ]);
  chart(`${scene}, giới hạn: ${limit}`, results);
}

function chart(title, results) {
  const W = 1100, H = 90, MAX = 400;                // trục đứng cố định 400 ms để 4 biểu đồ so được với nhau
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  canvas.style.cssText = 'background:#f6f8fb;margin-bottom:10px';
  const c = canvas.getContext('2d'), bar = W / Math.max(results.length, 200);
  results.forEach((r, i) => {
    const h = Math.min(H, r.totalMs / MAX * H);
    c.fillStyle = r.stage2Runs ? '#d1495b' : '#4a7bd0';
    c.fillRect(i * bar, H - h, Math.max(1, bar - 1), h);
  });
  const label = document.createElement('div');
  label.textContent = `${title} (khung cao ${MAX} ms, cột cao hơn bị cắt)`;
  $('charts').append(label, canvas);
}
