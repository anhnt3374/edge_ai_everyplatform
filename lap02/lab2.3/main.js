import { loadFile, clearStore } from '../shared/model-store.js';
import { Detector } from '../shared/detector.js';
import { loadTestImage, measure, addRow } from '../shared/bench.js';

const $ = (id) => document.getElementById(id);
const MODEL = '/models/yolo11n.onnx';
// Runtime còn nặng hơn model! Chỉ lưu model thôi thì F5 vẫn phải tải gần 29 MB.
const RUNTIME = '/vendor/ort-wasm-simd-threaded.asyncify.wasm';

$('reload').onclick = () => location.reload();
$('clear').onclick = async () => {
  await clearStore();
  $('status').textContent = 'Đã xóa. Nhấn F5 để thấy trang tải lại từ mạng.';
};

try {
  $('status').textContent = 'Đang nạp...';
  const files = await Promise.all([MODEL, RUNTIME].map(async (url) => ({ url, ...(await loadFile(url)) })));
  for (const f of files) addRow($('rows'), [f.url.split('/').pop(), (f.buffer.byteLength / 1e6).toFixed(1), f.from, f.ms.toFixed(0)]);

  // Chạy thử để chứng minh file lấy từ OPFS dùng được thật.
  const [model, runtime] = files;
  const detector = await Detector.create({ ep: 'wasm', threads: 4, model: model.buffer, wasmBinary: runtime.buffer });
  const { boxes } = await measure(detector, await loadTestImage(), 1);
  detector.dispose();

  const { usage, quota } = await navigator.storage.estimate();
  $('result').textContent = `Chạy thử model: tìm thấy ${boxes.length} vật thể trong ảnh mẫu.\n` +
    `Trang này đang dùng ${(usage / 1e6).toFixed(1)} MB, tối đa ${(quota / 1e9).toFixed(1)} GB.`;
  $('status').textContent = 'Sẵn sàng';
} catch (err) {
  $('status').textContent = `Lỗi: ${err.message}`;
}
