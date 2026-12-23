// Server FLOW giả: nhận bản tin HTTP từ Lab 6.2, ghi ra file JSONL mà flow-sim đọc được.
//   node lap06/flow-receiver.mjs        ->  lap06/out/<camera_id>.jsonl
//
// Định dạng mỗi dòng theo flow-sim/prepare/adapters/jsonl.py:
//   {"t": giây, "frame_size": [w, h], "objects": [{"id", "class", "box", "score", "attributes"}]}
import http from 'node:http';
import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const PORT = 8030, MAX_BODY = 5e6;
const OUT = path.join(import.meta.dirname, 'out');
const ALLOWED = ['http://127.0.0.1:8020', 'http://localhost:8020'];     // chỉ trang lab được phép gửi

export function toFlowSim(event) {
  return {
    t: Date.parse(event.timestamp) / 1000,
    frame_size: event.frame_size,
    objects: event.tracks.map((k) => ({
      id: k.id, class: k.class, box: k.box, score: k.score,
      attributes: { ...(k.identity && { identity: k.identity.name }), ...(k.plate && { plate: k.plate.text }) },
    })),
  };
}

async function save(events) {
  if (!Array.isArray(events)) throw new Error('cần một mảng bản tin');
  const files = new Map();
  for (const e of events) {
    if (e.schema !== 'edge-ai.observation/1' || !Array.isArray(e.tracks)) throw new Error('sai schema');
    // camera_id do bên ngoài gửi vào và được dùng làm tên file, nên phải lọc ký tự lạ.
    const name = String(e.camera_id).replace(/[^\w-]/g, '_').slice(0, 60);
    files.set(name, (files.get(name) ?? '') + JSON.stringify(toFlowSim(e)) + '\n');
  }
  await mkdir(OUT, { recursive: true });
  for (const [name, text] of files) await appendFile(path.join(OUT, `${name}.jsonl`), text);
  return events.length;
}

if (process.argv[1] === import.meta.filename) {
  let total = 0;
  http.createServer(async (req, res) => {
    const { origin } = req.headers;
    // Trang ở cổng 8020 gọi sang cổng 8030 là khác origin: trình duyệt chỉ cho phép khi có header này (CORS).
    if (ALLOWED.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    if (req.method !== 'POST' || req.url !== '/events') return res.writeHead(404).end();
    if (origin && !ALLOWED.includes(origin)) return res.writeHead(403).end();
    try {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > MAX_BODY) throw new Error('bản tin quá lớn');
      }
      total += await save(JSON.parse(body));
      process.stdout.write(`\rĐã nhận ${total} bản tin`);
      res.writeHead(204).end();
    } catch (err) {
      res.writeHead(400).end(err.message);
    }
  }).listen(PORT, '127.0.0.1', () => console.log(`FLOW giả đang nghe http://127.0.0.1:${PORT}/events, ghi vào ${OUT}`));
}
