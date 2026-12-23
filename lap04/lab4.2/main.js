import { WorkerClient } from '/lap02/shared/worker-client.js';
import { median } from '/lap02/shared/bench.js';

const $ = (id) => document.getElementById(id);

/** items: [{ blob, answer }]. answer bỏ trống nếu không biết đáp án. */
async function exam(items) {
  $('go').disabled = $('file').disabled = true;
  $('rows').replaceChildren();
  $('status').textContent = 'Đang nạp model...';
  const worker = new WorkerClient(new URL('worker.js', import.meta.url));
  try {
    await worker.call('init', { ep: $('ep').value, ocrUrl: `/models/${$('model').value}.onnx` });
    const results = [];
    for (const { blob, answer } of items) {
      $('status').textContent = `Ảnh ${results.length + 1}/${items.length}`;
      const r = await worker.call('read', { blob });
      r.text = r.chars.map((c) => c.char).join('');
      results.push({ ...r, answer });
      showRow(r, answer);
    }
    const graded = results.filter((r) => r.answer);
    const wholeOk = graded.filter((r) => r.text === r.answer).length;
    const total = graded.reduce((s, r) => s + r.answer.length, 0);
    const charsOk = graded.reduce((s, r) => s + [...r.answer].filter((c, i) => c === r.text[i]).length, 0);
    const later = results.slice(1);                        // lần đầu còn tốn thời gian biên dịch shader
    $('result').textContent =
      (graded.length ? `Đúng cả biển: ${wholeOk}/${graded.length} | Đúng từng ký tự: ${charsOk}/${total} (${(charsOk / total * 100).toFixed(1)}%)\n` : '') +
      (later.length ? `Tìm biển ${median(later.map((r) => r.findMs)).toFixed(1)} ms | Đọc chữ ${median(later.map((r) => r.readMs)).toFixed(1)} ms` : 'Xong 1 ảnh');
    $('status').textContent = 'Xong';
  } catch (err) {
    $('status').textContent = `Lỗi: ${err.message}`;
  } finally {
    worker.dispose();
    $('go').disabled = $('file').disabled = false;
  }
}

function showRow({ chars, image }, answer) {
  const tr = $('rows').insertRow();
  const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
  canvas.getContext('2d').drawImage(image, 0, 0);
  image.close();
  canvas.style.width = '144px';
  tr.insertCell().append(canvas);
  const cell = tr.insertCell();
  cell.style.font = '600 22px ui-monospace, monospace';
  chars.forEach(({ char, score }, i) => {
    const span = document.createElement('span');
    span.textContent = char;
    span.title = `${(score * 100).toFixed(1)}%`;
    span.style.opacity = Math.max(0.25, score ** 2);
    if (answer && answer[i] !== char) span.style.color = '#c00';
    cell.append(span);
  });
  tr.insertCell().textContent = answer ?? '';
}

$('go').onclick = async () => {
  const answers = await (await fetch('/models/samples/plates.json')).json();
  exam(await Promise.all(Object.entries(answers).map(async ([file, answer]) => (
    { answer, blob: await (await fetch(`/models/samples/plates/${file}`)).blob() }))));
};
$('file').onchange = () => $('file').files.length && exam([...$('file').files].map((blob) => ({ blob })));
