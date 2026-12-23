// Phía FLOW. Không import gì từ phần AI: chỉ biết định dạng JSON.
const $ = (id) => document.getElementById(id);
const last = new Map();        // id -> hoành độ lần trước, để biết có đi qua vạch không
let crossed = 0, lost = 0, expected = null;

window.addEventListener('message', ({ origin, data }) => {
  // Trang nào cũng có thể gửi message tới đây, nên phải kiểm tra người gửi.
  if (origin !== location.origin || data?.type !== 'edge-ai.observation/1') return;
  data.events.forEach(receive);
});

function receive(event) {
  if (event.sequence === 0) { last.clear(); crossed = lost = 0; }          // module AI vừa chạy lại
  else if (expected !== null && event.sequence > expected) lost += event.sequence - expected;
  expected = event.sequence + 1;

  const [w, h] = event.frame_size;
  const line = $('line').value / 100 * w;
  const { width: W, height: H } = $('map'), c = $('map').getContext('2d');
  c.clearRect(0, 0, W, H);
  c.font = '13px system-ui';
  for (const t of event.tracks) {
    const [x1, y1, x2, y2] = t.box, x = (x1 + x2) / 2;
    if (last.has(t.id) && (last.get(t.id) < line) !== (x < line)) crossed++;
    last.set(t.id, x);
    c.strokeStyle = c.fillStyle = `hsl(${Number(t.id) * 67 + 200} 80% 60%)`;
    c.strokeRect(x1 / w * W, y1 / h * H, (x2 - x1) / w * W, (y2 - y1) / h * H);
    c.fillText(`#${t.id}`, x1 / w * W, y1 / h * H - 4);
  }
  c.fillStyle = '#e33';
  c.fillRect(line / w * W - 1, 0, 2, H);

  $('count').textContent = `Đã qua vạch: ${crossed} | Bản tin bị mất: ${lost}`;
  $('json').textContent = JSON.stringify(event, null, 1);
  $('tracks').replaceChildren(...event.tracks.slice(0, 8).map((t) => {
    const tr = document.createElement('tr');
    for (const text of [t.id, t.class, t.identity?.name ?? t.plate?.text ?? '']) tr.insertCell().textContent = text;
    return tr;
  }));
}
