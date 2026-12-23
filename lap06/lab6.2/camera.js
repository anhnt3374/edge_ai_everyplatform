// Phía AI: chạy pipeline của Lab 5.1, đưa kết quả cho FlowBridge. Hết việc.
import { Session } from '../../lap05/shared/session.js';
import { openFile } from '../../lap02/shared/live.js';
import { FlowBridge, viaAll, viaHttp, viaPostMessage } from '../shared/flow-bridge.js';

const $ = (id) => document.getElementById(id);
const SAMPLES = { face: '/models/samples/crowd.mp4', gate: '/models/samples/plates.mp4', road: '/models/sample.mp4' };
let session = null, bridge = null, turn = 0;

async function start() {
  stop();
  const mine = ++turn;
  const branch = $('branch').value, src = $('file').files[0] ?? SAMPLES[branch];
  const toParent = viaPostMessage(window.parent, location.origin);
  const myBridge = bridge = new FlowBridge({
    cameraId: $('cameraId').value.trim() || 'cam-01',
    send: $('http').checked ? viaAll(toParent, viaHttp('http://127.0.0.1:8030/events')) : toParent,
  });
  const times = [];
  $('hud').textContent = 'Đang nạp model...';
  try {
    const s = await Session.start({
      kind: branch === 'face' ? 'face' : 'plate', options: branch === 'face' ? { budget: 2 } : { mode: branch },
      ep: 'webgpu', video: $('video'), overlay: $('overlay'), openVideo: () => openFile($('video'), src),
      onResult(result, size) {
        const now = performance.now();
        times.push(now);
        while (now - times[0] > 1000) times.shift();
        myBridge.publish(result, size, times.length);
        const { sent, dropped, errors } = myBridge.stats;
        $('hud').textContent = `AI ${times.length} FPS | Đã gửi ${sent} | Chờ gửi ${myBridge.queue.length} | Bỏ ${dropped} | Lỗi ${errors}`;
      },
      onError: fail,
    });
    if (mine === turn) session = s; else s.stop();
  } catch (err) {
    if (mine === turn) fail(err);
  }
}

function stop() {
  turn++;
  session?.stop();
  bridge?.close();
  session = bridge = null;
  $('hud').textContent = 'Đã dừng';
}
function fail(err) { stop(); $('hud').textContent = `Lỗi: ${err.message}`; }

$('run').onclick = start;
$('stop').onclick = stop;
