// Đọc mã thời gian mà scripts/fake-camera.sh đóng lên góc hình rồi tính độ trễ.
//
// Dải mã: 18 ô 32x32 px = [trắng][đen] + 16 bit của (epoch_ms mod 65536), bit cao trước.
// Tính được vì FFmpeg và trình duyệt chạy cùng máy, dùng chung một đồng hồ.

const CELLS = 18;
const CELL_PX = 32;
const FRAME_WIDTH = 1280;
const WRAP = 65536;

export class LatencyMeter {
  constructor(video) {
    this.video = video;
    this.ctx = new OffscreenCanvas(CELLS, 1).getContext('2d', { willReadFrequently: true });
    this.ctx.imageSmoothingEnabled = false;   // lấy đúng 1 pixel giữa ô, không trộn ô bên cạnh
    this.reset();

    // Callback chạy mỗi khi có frame MỚI được đưa đi hiển thị (khác rAF: chạy theo màn hình).
    const onFrame = () => {
      this.measure();
      this.handle = video.requestVideoFrameCallback(onFrame);
    };
    this.handle = video.requestVideoFrameCallback(onFrame);
  }

  reset() {
    this.samples = [];
    this.last = null;
    this.frameTimes = [];
  }

  measure() {
    const now = performance.timeOrigin + performance.now();
    this.frameTimes.push(now);

    const stamp = this.readStamp();
    if (stamp === null) return;
    // Cộng WRAP rồi mod lần nữa để không ra số âm khi bộ đếm 16 bit quay vòng.
    this.last = ((now - stamp) % WRAP + WRAP) % WRAP;
    this.samples.push(this.last);
    if (this.samples.length > 1800) this.samples.shift();   // giữ ~1 phút gần nhất
  }

  readStamp() {
    const { video, ctx } = this;
    // Độ phân giải thật có thể khác 1280 nên quy đổi kích thước ô.
    const cell = CELL_PX * video.videoWidth / FRAME_WIDTH;
    // Thu cả dải về 18x1 px: mỗi ô còn 1 pixel.
    ctx.drawImage(video, 0, 0, CELLS * cell, cell, 0, 0, CELLS, 1);
    const px = ctx.getImageData(0, 0, CELLS, 1).data;
    const isWhite = (i) => px[i * 4 + 1] > 128;

    if (!isWhite(0) || isWhite(1)) return null;   // không thấy 2 ô mốc: hình không có mã
    let value = 0;
    for (let i = 2; i < CELLS; i++) value = value * 2 + (isWhite(i) ? 1 : 0);
    return value;
  }

  stats() {
    const now = performance.timeOrigin + performance.now();
    this.frameTimes = this.frameTimes.filter((t) => now - t < 1000);
    const sorted = [...this.samples].sort((a, b) => a - b);
    const at = (q) => sorted[Math.floor(q * (sorted.length - 1))];
    return { last: this.last, p50: at(0.5), p95: at(0.95), fps: this.frameTimes.length, count: sorted.length };
  }

  stop() { this.video.cancelVideoFrameCallback(this.handle); }
}
