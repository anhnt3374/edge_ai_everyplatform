// HLS: server cắt video thành segment, client tải playlist .m3u8 rồi tải từng segment qua HTTP.
// Thư viện hls.js (biến toàn cục Hls, nạp trong index.html) lo việc tải và nạp vào MSE.

export async function playHLS(video, streamName) {
  const url = `/api/stream.m3u8?src=${encodeURIComponent(streamName)}&mp4`;

  const hls = new Hls({
    liveSyncDurationCount: 1,         // đứng cách mép live 1 segment (mặc định là 3)
    liveMaxLatencyDurationCount: 5,   // tụt quá 5 segment thì nhảy tới
    backBufferLength: 5,              // chỉ giữ 5 giây đã phát
  });
  hls.on(Hls.Events.ERROR, (_, data) => {
    console.warn('hls.js:', data.type, data.details, data.fatal ? '(fatal)' : '');
  });
  hls.loadSource(url);
  hls.attachMedia(video);

  return () => hls.destroy();
}
