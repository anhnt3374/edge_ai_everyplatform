import { Session } from '../shared/session.js';
import { Pipeline } from '../shared/pipeline.js';
import { clearPeople, loadPeople, normalize, savePeople } from '../shared/gallery.js';
import { openFile } from '/lap02/shared/live.js';
import { playWebRTC } from '/lap02/shared/webrtc.js';
import { openSource } from '/lap02/shared/source.js';

const $ = (id) => document.getElementById(id);
const video = $('video');
const SAMPLES = { face: '/models/samples/apollo11.mp4', gate: '/models/samples/plates.mp4', road: '/models/sample.mp4' };

// ---------- Chạy và dừng ----------

let session = null;
let turn = 0;          // tăng mỗi lần bấm nút, để biết lần bấm cũ đã hết hiệu lực
let recent = [];       // kết quả trong 1 giây gần nhất, cho HUD

async function start(openVideo) {
  stop();
  const mine = ++turn;
  $('hud').textContent = 'Đang nạp model...';
  $('plates').replaceChildren();
  const branch = $('branch').value;
  try {
    const s = await Session.start({
      kind: branch === 'face' ? 'face' : 'plate',
      options: branch === 'face' ? {} : { mode: branch },
      ep: $('ep').value, video, overlay: $('overlay'), openVideo, onResult, onError: fail,
    });
    if (mine === turn) session = s; else s.stop();
  } catch (err) {
    if (mine === turn) fail(err);
  }
}

function stop() {
  turn++;
  session?.stop();
  session = null;
  recent = [];
  $('hud').textContent = 'Đã dừng';
}
function fail(err) { stop(); $('hud').textContent = `Lỗi: ${err.message}`; }

function onResult(result) {
  recent.push(result);
  for (const { id, text, image } of result.thumbs ?? []) {
    const tr = $('plates').insertRow(0);
    tr.insertCell().textContent = id;
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
    canvas.style.width = '120px';
    canvas.getContext('2d').drawImage(image, 0, 0);
    image.close();
    tr.insertCell().append(canvas);
    tr.insertCell().textContent = text;
    if ($('plates').rows.length > 12) $('plates').deleteRow(-1);
  }
}

setInterval(() => {
  if (!session || !recent.length) return;
  const n = recent.length, sum = (key) => recent.reduce((s, r) => s + r[key], 0);
  $('hud').textContent =
    `AI ${n} FPS | Stage 1 (tìm + bám theo) ${(sum('detectMs') / n).toFixed(1)} ms | Stage 2 (nhận dạng) ${(sum('stage2Ms') / n).toFixed(1)} ms\n` +
    `${recent.at(-1).tracks.length} đối tượng | Stage 2 chạy ${sum('stage2Runs')} lần trong giây qua`;
  recent = [];
}, 1000);

$('sample').onclick = () => start(() => openFile(video, SAMPLES[$('branch').value]));
$('file').onchange = () => $('file').files[0] && start(() => openFile(video, $('file').files[0]));
$('live').onclick = () => start(async () => {
  const close = await playWebRTC(video, await openSource($('url').value));
  video.play().catch(() => {});
  return close;
});
$('stop').onclick = stop;
$('branch').onchange = () => {
  stop();
  $('facePanel').hidden = $('branch').value !== 'face';
  $('platePanel').hidden = $('branch').value === 'face';
};

// ---------- Danh sách người quen ----------

async function changed() {
  const people = await loadPeople();
  const real = people.filter((p) => !p.fake);
  $('people').textContent = people.length
    ? `${people.length} người: ${real.map((p) => p.name).join(', ')}${people.length > real.length ? ` và ${people.length - real.length} người giả` : ''}`
    : 'Chưa có ai. Mọi khuôn mặt sẽ là "người lạ".';
  if (session && $('branch').value === 'face') await session.pipeline.call('reloadPeople');
}

async function enroll(items) {
  // Đang chạy nhánh khuôn mặt thì mượn luôn pipeline đó, không thì mở tạm một cái.
  const borrowed = session && $('branch').value === 'face' ? session.pipeline : null;
  const pipeline = borrowed ?? await Pipeline.create('face', $('ep').value);
  try {
    for (const { name, blob } of items) {
      await savePeople([{ name, vector: await pipeline.call('embedPhoto', { blob }) }]);
    }
  } finally {
    if (!borrowed) pipeline.dispose();
  }
}

/** Bọc các nút: khóa nút khi đang làm, báo lỗi ra màn hình, xong thì cập nhật danh sách. */
const action = (id, event, work) => {
  $(id)[event] = async () => {
    $(id).disabled = true;
    $('people').textContent = 'Đang xử lý...';
    let message = null;
    try { await work(); } catch (err) { message = `Lỗi: ${err.message}`; }
    await changed();
    if (message) $('people').textContent = message;
    $(id).disabled = false;
  };
};

action('seed', 'onclick', async () => {
  const items = { 'Neil Armstrong': 'neil-armstrong', 'Buzz Aldrin': 'buzz-aldrin', 'Michael Collins': 'michael-collins' };
  await enroll(await Promise.all(Object.entries(items).map(async ([name, file]) => (
    { name, blob: await (await fetch(`/models/samples/faces/${file}.jpg`)).blob() }))));
});
// Vector ngẫu nhiên không giống mặt ai cả. Dùng để thấy tìm trong 100 người vẫn gần như tức thì.
action('crowd', 'onclick', () => savePeople(Array.from({ length: 100 }, (_, i) => (
  { name: `Người giả ${i + 1}`, fake: true, vector: normalize(Array.from({ length: 128 }, () => Math.random() + Math.random() + Math.random() - 1.5)) }))));
action('clear', 'onclick', clearPeople);
action('photo', 'onchange', async () => {
  const blob = $('photo').files[0], name = $('name').value.trim();
  $('photo').value = '';
  if (!name) throw new Error('hãy nhập tên trước khi chọn ảnh');
  await enroll([{ name, blob }]);
});
changed();
