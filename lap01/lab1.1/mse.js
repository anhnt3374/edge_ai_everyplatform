// MSE: server đóng H.264 vào các mẩu fMP4, gửi qua WebSocket (TCP);
// JS tự nạp từng mẩu vào SourceBuffer, thẻ <video> giải mã từ buffer đó.

const CODECS = ['avc1.640029', 'avc1.64002A', 'avc1.42E01F', 'hvc1.1.6.L153.B0'];

export async function playMSE(video, streamName) {
  const mediaSource = new MediaSource();
  const objectUrl = URL.createObjectURL(mediaSource);
  video.src = objectUrl;
  await new Promise((r) => mediaSource.addEventListener('sourceopen', r, { once: true }));
  URL.revokeObjectURL(objectUrl);

  const ws = new WebSocket(`ws://${location.host}/api/ws?src=${encodeURIComponent(streamName)}`);
  ws.binaryType = 'arraybuffer';

  const queue = [];   // các mẩu fMP4 chưa nạp được
  let sourceBuffer = null;

  // SourceBuffer chỉ nhận 1 thao tác mỗi lúc: khi "updating" thì phải xếp hàng.
  function pump() {
    if (!sourceBuffer || sourceBuffer.updating || mediaSource.readyState !== 'open') return;

    const buffered = sourceBuffer.buffered;
    if (buffered.length) {
      const start = buffered.start(0);
      const end = buffered.end(buffered.length - 1);

      // Live thì không cần tua lại: xóa phần cũ, nếu không RAM tăng mãi.
      if (end - start > 15) {
        sourceBuffer.remove(start, end - 5);
        return;   // 'updateend' sẽ gọi lại pump()
      }
      chaseLiveEdge(video, start, end);
    }
    if (queue.length) sourceBuffer.appendBuffer(queue.shift());
  }

  ws.onopen = () => {
    const supported = CODECS.filter((c) => MediaSource.isTypeSupported(`video/mp4; codecs="${c}"`));
    ws.send(JSON.stringify({ type: 'mse', value: supported.join() }));
  };
  ws.onmessage = (e) => {
    if (typeof e.data !== 'string') {
      queue.push(e.data);
      pump();
      return;
    }
    const msg = JSON.parse(e.data);
    if (msg.type === 'mse') {          // server báo codec thật, vd video/mp4; codecs="avc1.42C01F"
      sourceBuffer = mediaSource.addSourceBuffer(msg.value);
      sourceBuffer.mode = 'segments';
      sourceBuffer.addEventListener('updateend', pump);
      pump();
    } else if (msg.type === 'error') {
      console.error('go2rtc:', msg.value);
    }
  };

  return () => {
    ws.close();
    video.removeAttribute('src');
    video.load();
  };
}

// MSE không tự bám live: khựng 1 lần là trễ thêm mãi mãi. Phải tự đuổi theo mép buffer.
function chaseLiveEdge(video, start, end) {
  const behind = end - video.currentTime;
  if (video.currentTime < start || behind > 2) {
    video.currentTime = Math.max(start, end - 0.1);   // tụt quá xa: nhảy thẳng
  } else {
    video.playbackRate = behind > 0.3 ? 1.1 : 1;      // tụt ít: phát nhanh hơn 10%
  }
}
