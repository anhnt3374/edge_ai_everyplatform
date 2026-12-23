const $ = (id) => document.getElementById(id);
const video = $('video');

$('go').onclick = async () => {
  $('go').disabled = true;
  $('rows').replaceChildren();
  $('info').textContent = '';
  const worker = new Worker('worker.js', { type: 'module' });
  try {
    const frame = await grabFrame($('file').files[0]);
    $('info').textContent = `Frame ${frame.displayWidth}x${frame.displayHeight}, định dạng ${frame.format}, ` +
      `chuẩn màu ${frame.colorSpace.matrix ?? 'không ghi'}, dải ${frame.colorSpace.fullRange ? 'đủ (0..255)' : 'hẹp (16..235)'}`;
    const results = await new Promise((resolve, reject) => {
      worker.onerror = (e) => reject(new Error(e.message || 'Worker không nạp được'));
      worker.onmessage = ({ data }) => {
        if (data.error) reject(new Error(data.error));
        else if (data.progress) $('status').textContent = data.progress;
        else resolve(data.results);
      };
      // Cả 3 cách xử lý CÙNG một frame, để so sánh công bằng và đối chiếu được kết quả.
      worker.postMessage({ frame, rounds: Number($('rounds').value) }, [frame]);
    });

    const base = results[0].total;
    for (const r of results) {
      const tr = $('rows').insertRow();
      const saved = r === results[0] ? '-' : `${((1 - r.total / base) * 100).toFixed(0)}%`;
      for (const text of [r.name, r.pre.toFixed(1), r.total.toFixed(1), saved, r.diff.toFixed(2), r.count]) tr.insertCell().textContent = text;
    }
    $('status').textContent = 'Xong';
  } catch (err) {
    $('status').textContent = `Lỗi: ${err.message}`;
  } finally {
    worker.terminate();
    $('go').disabled = false;
  }
};

async function grabFrame(file) {
  video.src = file ? URL.createObjectURL(file) : '/models/sample.mp4';
  await video.play();
  await new Promise((r) => video.requestVideoFrameCallback(r));
  video.pause();
  if (video.duration > 3) {
    video.currentTime = 3;
    await new Promise((r) => { video.onseeked = r; });
  }
  return new VideoFrame(video);
}
