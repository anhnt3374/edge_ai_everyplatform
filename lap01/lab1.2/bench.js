// So 3 cách gửi 1 frame 1080p (RGBA = 8,3 MB) sang Worker.
//   send: thời gian Main Thread bị chặn trong postMessage()
//   khứ hồi: từ lúc gửi tới lúc nhận trả lời (gồm cả việc Worker giải mã message)

const W = 1920, H = 1080, ROUNDS = 30;

const CASES = {
  'ArrayBuffer, copy    ': () => ({ payload: new ArrayBuffer(W * H * 4), transfer: false }),
  'ArrayBuffer, transfer': () => ({ payload: new ArrayBuffer(W * H * 4), transfer: true }),
  'VideoFrame,  transfer': () => ({ payload: makeFrame(), transfer: true }),
};

const canvas = new OffscreenCanvas(W, H);
canvas.getContext('2d').fillRect(0, 0, W, H);
const makeFrame = () => new VideoFrame(canvas, { timestamp: 0 });

export async function runBench(worker) {
  const lines = [];
  for (const [name, make] of Object.entries(CASES)) {
    const send = [], roundTrip = [];
    for (let i = 0; i < ROUNDS; i++) {
      const { payload, transfer } = make();
      const reply = nextReply(worker);

      const t0 = performance.now();
      worker.postMessage({ type: 'bench', payload }, transfer ? [payload] : []);
      const t1 = performance.now();
      await reply;

      send.push(t1 - t0);
      roundTrip.push(performance.now() - t0);
      // Sau transfer, bản ở Main Thread rỗng: payload.byteLength === 0.
      if (transfer && payload.byteLength) throw new Error('Buffer chưa được transfer');
    }
    lines.push(`${name}  send ${show(send)} | khứ hồi ${show(roundTrip)}`);
  }
  return lines.join('\n') + `\n(trung vị ${ROUNDS} lần)`;
}

function nextReply(worker) {
  return new Promise((resolve) => {
    worker.addEventListener('message', function handler({ data }) {
      if (data.type !== 'bench-done') return;
      worker.removeEventListener('message', handler);
      resolve();
    });
  });
}

const median = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
// Đồng hồ trình duyệt chỉ chính xác tới 0,1 ms (chống tấn công đo thời gian).
const show = (a) => { const m = median(a); return m < 0.1 ? '< 0.1 ms' : `${m.toFixed(1)} ms`; };
