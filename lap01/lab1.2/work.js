// Phần xử lý DÙNG CHUNG cho cả hai chế độ. Code giống hệt nhau, chỉ khác thread chạy nó,
// nên chênh lệch về độ mượt là do vị trí chạy chứ không do thuật toán.

/** source: HTMLVideoElement (Main Thread) hoặc VideoFrame (Worker). */
export function processFrame(ctx, source, workMs) {
  const { width, height } = ctx.canvas;

  const t0 = performance.now();
  ctx.drawImage(source, 0, 0, width, height);
  const image = ctx.getImageData(0, 0, width, height);   // lấy pixel về RAM cho CPU đọc
  const t1 = performance.now();

  const brightness = fakeInference(image.data, workMs);
  const t2 = performance.now();

  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 420, 60);
  ctx.fillStyle = '#0f0';
  ctx.font = '32px monospace';
  ctx.fillText(`brightness ${brightness.toFixed(1)}`, 16, 42);
  const t3 = performance.now();

  // Hiện thành các thanh có tên trong DevTools > Performance > Timings.
  measure('pre', t0, t1);
  measure('infer', t1, t2);
  measure('post', t2, t3);

  return { pre: t1 - t0, infer: t2 - t1, post: t3 - t2 };
}

// Giả làm model: chiếm CPU đúng workMs. Không dùng setTimeout vì setTimeout nhả thread ra,
// sẽ không thấy được hiện tượng nghẽn.
function fakeInference(pixels, workMs) {
  const end = performance.now() + workMs;
  let sum = 0, n = 0, i = 0;
  do {
    for (let k = 0; k < 1000; k++) {
      sum += pixels[i + 1];
      n++;
      i = (i + 4) % pixels.length;
    }
  } while (performance.now() < end);
  return sum / n;
}

function measure(name, start, end) {
  performance.measure(name, { start, end });
  performance.clearMeasures(name);   // trace đã ghi rồi; không xóa thì danh sách entry phình mãi
}
