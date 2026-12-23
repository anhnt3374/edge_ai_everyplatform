// Một camera biết tự nối lại khi rớt mạng.
import { openFile } from '../../lap02/shared/live.js';
import { playWebRTC } from '../../lap02/shared/webrtc.js';
import { openSource } from '../../lap02/shared/source.js';

/** Chờ 1, 2, 4, 8 rồi tối đa 15 giây. Nối lại dồn dập khi server đang chết chỉ làm nó chết lâu hơn. */
export const backoffMs = (attempt) => Math.min(15000, 1000 * 2 ** attempt);

const STALL_MS = 5000;

export class Camera {
  /** source: 'rtsp://...' hoặc đường dẫn file video. onState(text): báo trạng thái ra giao diện. */
  constructor({ id, video, source, onState = () => {} }) {
    Object.assign(this, { id, video, source, onState });
    this.fresh = false;            // có frame mới mà chưa ai lấy
    this.frames = 0;
    this.reconnects = -1;          // lần nối đầu tiên không tính là nối lại
    this.running = false;
  }

  start() {
    this.running = true;
    const onFrame = () => {
      if (!this.running) return;
      this.video.requestVideoFrameCallback(onFrame);
      this.fresh = true;
      this.frames++;
      this.attempt = 0;            // có hình trở lại thì lần rớt sau lại chờ từ 1 giây
      this.lastFrameAt = performance.now();
    };
    this.video.requestVideoFrameCallback(onFrame);
    this.keepAlive();
  }

  /** Vòng lặp sống suốt đời camera: nối -> canh chừng -> hỏng thì đóng, chờ, nối lại. */
  async keepAlive() {
    this.attempt = 0;
    while (this.running) {
      let close = null;
      try {
        this.onState('đang nối');
        close = await this.open();
        this.reconnects++;
        this.lastFrameAt = performance.now();
        this.onState('đang chạy');
        await this.untilStalled();
        if (this.running) this.onState('mất hình');
      } catch (err) {
        this.onState(`lỗi: ${err.message}`);
      } finally {
        close?.();
      }
      if (this.running) await sleep(backoffMs(this.attempt++));
    }
  }

  async open() {
    const { video, source } = this;
    if (!/^rtsps?:/.test(source)) return openFile(video, source);
    const close = await playWebRTC(video, await openSource(source));
    video.play().catch(() => {});
    return close;
  }

  /**
   * Chỉ dùng MỘT dấu hiệu cho mọi kiểu hỏng: quá 5 giây không có frame mới. Trạng thái của WebRTC
   * không đủ tin: camera mất điện nhưng go2rtc còn sống thì kết nối vẫn báo "connected".
   */
  async untilStalled() {
    while (this.running && performance.now() - this.lastFrameAt < STALL_MS) {
      await sleep(500);
      // Tab bị ẩn thì trình duyệt ngừng vẽ video để tiết kiệm. Đó không phải là hỏng.
      if (document.hidden) this.lastFrameAt = performance.now();
    }
  }

  /** Lấy frame mới nhất, hoặc null nếu chưa có gì mới. Người gọi phải close(). */
  take() {
    if (!this.fresh || this.video.readyState < 2) return null;
    this.fresh = false;
    return new VideoFrame(this.video);
  }

  stop() { this.running = false; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
