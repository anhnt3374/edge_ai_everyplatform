import { playWebRTC } from './webrtc.js';
import { playMSE } from './mse.js';
import { playHLS } from './hls.js';
import { LatencyMeter } from './latency.js';
import { openSource } from './source.js';

const PLAYERS = { webrtc: playWebRTC, mse: playMSE, hls: playHLS };
const $ = (id) => document.getElementById(id);

const running = {};     // tên -> { stop, meter, status }

async function startAll() {
  stopAll();
  let source;
  try { source = await openSource($('url').value); } catch (err) { return alert(err.message); }
  // allSettled: một giao thức lỗi không làm hỏng hai giao thức kia.
  await Promise.allSettled(Object.entries(PLAYERS).map(async ([name, play]) => {
    const video = $(name);
    const entry = running[name] = { stop: null, meter: new LatencyMeter(video), status: 'đang nối' };
    try {
      const stop = await play(video, source);
      if (running[name] !== entry) return stop();   // đã bấm Dừng trong lúc đang nối
      entry.stop = stop;
      entry.status = 'đã nối';
    } catch (err) {
      entry.status = `lỗi: ${err.message}`;
      console.error(name, err);
    }
  }));
}

function stopAll() {
  for (const [name, entry] of Object.entries(running)) {
    entry.meter.stop();
    entry.stop?.();
    delete running[name];
  }
}

function render() {
  const ms = (v) => (v == null ? '-' : v.toFixed(0));
  $('rows').replaceChildren(...Object.keys(PLAYERS).map((name) => {
    const entry = running[name];
    const s = entry?.meter.stats() ?? {};
    const tr = document.createElement('tr');
    for (const text of [name, entry?.status ?? 'dừng', ms(s.last), ms(s.p50), ms(s.p95), s.fps ?? '-', entry && $(name).videoWidth ? `${$(name).videoWidth}x${$(name).videoHeight}` : '-', s.count ?? '-']) {
      tr.insertCell().textContent = text;
    }
    return tr;
  }));
}

$('start').onclick = startAll;
$('stop').onclick = stopAll;
$('reset').onclick = () => Object.values(running).forEach((e) => e.meter.reset());
setInterval(render, 500);
render();
