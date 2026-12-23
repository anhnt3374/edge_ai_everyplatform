// Vòng lặp nhận diện trực tiếp, dùng lại ở mọi lab từ đây về sau.

/**
 * Gọi process(frame) lần lượt cho các frame của video. AI chậm hơn video thì bỏ frame cũ, luôn giữ
 * frame mới nhất (đã giải thích ở Lab 1.2). process() phải close() hoặc transfer frame nó nhận.
 * stop() ngừng ngay việc lấy frame, và trả về lời hứa báo khi frame cuối cùng đã xử lý xong.
 */
export function runLive(video, process, onError) {
  let alive = true, busy = false, pending = null, handle = 0;
  let finished = Promise.resolve();   // xong khi frame đang xử lý dở đã xong
  const stats = { video: 0, done: 0 };

  const onFrame = () => {
    if (!alive) return;
    handle = video.requestVideoFrameCallback(onFrame);
    stats.video++;
    const frame = new VideoFrame(video);
    if (!busy) { finished = loop(frame); return; }
    pending?.close();
    pending = frame;
  };
  handle = video.requestVideoFrameCallback(onFrame);

  async function loop(frame) {
    busy = true;
    try {
      while (frame && alive) {
        await process(frame);
        stats.done++;
        frame = pending;
        pending = null;
      }
    } catch (err) {
      if (alive) { stop(); onError(err); }
    } finally {
      busy = false;
    }
  }

  function stop() {
    alive = false;
    video.cancelVideoFrameCallback(handle);
    pending?.close();
    pending = null;
    return finished;
  }
  return { stats, stop };
}

// ---------- Mở nguồn hình. Mỗi hàm trả về một hàm để đóng lại. ----------

export async function openFile(video, src) {
  const url = typeof src === 'string' ? src : URL.createObjectURL(src);
  video.src = url;
  video.loop = true;
  await video.play();
  return () => {
    video.pause();
    video.removeAttribute('src');
    video.load();
    if (url !== src) URL.revokeObjectURL(url);
  };
}
