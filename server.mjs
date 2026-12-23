// Web server chung cho Lap 02 tới Lap 06 (Lap 01 do go2rtc phục vụ).
// Khác server tĩnh thường ở 3 điểm, xem (1) (2) (3).
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';

const ROOT = import.meta.dirname;
const PORT = 8020;
const GO2RTC = { host: '127.0.0.1', port: 1984 };   // server của Lap 01
// Chỉ phục vụ đúng những gì trang web cần, không phải cả thư mục dự án.
const PUBLIC = /^\/(index\.html|style\.css|(vendor|models)\/[\w./-]+|lap0[2-6]\/[\w./-]+\.(html|js|wasm|webmanifest|svg))$/;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.wasm': 'application/wasm', '.onnx': 'application/octet-stream', '.jpg': 'image/jpeg', '.mp4': 'video/mp4',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
};

http.createServer(async (req, res) => {
  // (1) Hai header này bật "cross-origin isolated". Thiếu chúng thì không có
  //     SharedArrayBuffer, và ORT lặng lẽ tụt về WASM 1 thread.
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  // (2) Cấm HTTP cache, để ở Lab 2.3 nếu model không tải lại thì chắc chắn là nhờ OPFS.
  res.setHeader('Cache-Control', 'no-store');

  let urlPath = req.url.split('?')[0];
  // (3) Chuyển tiếp API sang go2rtc để trang này xem được camera RTSP mà vẫn cùng origin.
  if (urlPath === '/api/webrtc' || urlPath === '/api/streams') return proxy(req, res);

  if (urlPath.endsWith('/')) urlPath += 'index.html';
  if (!PUBLIC.test(urlPath) || urlPath.includes('..')) return res.writeHead(404).end('Not found');
  const file = path.join(ROOT, urlPath);
  let size;
  try { size = (await stat(file)).size; } catch { return res.writeHead(404).end('Not found'); }

  res.setHeader('Content-Type', MIME[path.extname(file)] ?? 'application/octet-stream');
  res.setHeader('Accept-Ranges', 'bytes');
  // Thẻ <video> cần Range để tua và lặp lại.
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
  const start = range ? Number(range[1]) : 0;
  const end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (range && start > end) return res.writeHead(416).end();
  if (range) res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
  res.writeHead(range ? 206 : 200, { 'Content-Length': end - start + 1 });
  if (req.method === 'HEAD') return res.end();
  createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
}).listen(PORT, '127.0.0.1', () => console.log(`Mở trình duyệt: http://127.0.0.1:${PORT}/`));

function proxy(req, res) {
  // Trình duyệt gửi Origin ở request ghi; chặn trang web lạ mượn đường này để gọi go2rtc.
  if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) return res.writeHead(403).end();
  const headers = { 'content-type': req.headers['content-type'] ?? 'text/plain' };
  const upstream = http.request({ ...GO2RTC, path: req.url, method: req.method, headers }, (r) => {
    res.writeHead(r.statusCode, { 'Content-Type': r.headers['content-type'] ?? 'text/plain' });
    r.pipe(res);
  });
  upstream.on('error', () => res.headersSent ? res.destroy() : res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' })
    .end('go2rtc chưa chạy. Mở terminal khác và chạy: lap01/scripts/run.sh'));
  req.pipe(upstream);
}
