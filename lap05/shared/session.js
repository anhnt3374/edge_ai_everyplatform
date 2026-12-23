// Một phiên chạy: mở pipeline + nguồn hình, vẽ kết quả, dọn sạch khi dừng. Dùng cho Lab 5.1, 5.2, 6.2.
import { Pipeline } from './pipeline.js';
import { runLive } from '../../lap02/shared/live.js';
import { drawBoxes } from '../../lap02/shared/yolo.js';

export function labelOf(k) {
  if (k.className === 'face') {
    if (!k.ready) return `#${k.id} ...`;
    return `#${k.id} ${k.identity ?? 'người lạ'} ${k.similarity?.toFixed(2) ?? ''}`;
  }
  return `#${k.id} ${k.plate ?? k.className}${k.plate && !k.plateSure ? '?' : ''}`;
}

export class Session {
  /**
   * openVideo: hàm async mở nguồn hình, trả về hàm đóng.
   * onResult(result, frameInfo): gọi sau mỗi frame xử lý xong. onError(err): gọi khi phiên hỏng.
   */
  static async start({ kind, ep, options, video, overlay, openVideo, onResult = () => {}, onError }) {
    const s = new Session();
    s.closers = [];
    s.overlay = overlay;
    try {
      s.pipeline = await Pipeline.create(kind, ep, options);
      s.closers.push(await openVideo());
      s.live = runLive(video, async (frame) => {
        const { displayWidth: width, displayHeight: height } = frame;
        const result = await s.pipeline.process(frame);
        if (s.stopped) return;                   // đã dừng trong lúc chờ: đừng vẽ đè lên khung vừa xóa
        if (overlay) drawBoxes(overlay, result.tracks, width, height, labelOf, (k) => k.id * 67 + 200);
        onResult(result, { width, height });
      }, (err) => { s.stop(); onError(err); });
      return s;
    } catch (err) {
      s.stop();
      throw err;
    }
  }

  stop() {
    // Ngừng lấy frame trước, chờ frame đang xử lý dở xong rồi mới tắt model. Tắt ngang thì frame đó
    // không ai close(), Chrome sẽ cảnh báo "garbage collected without being closed".
    const { live, pipeline } = this;
    this.stopped = true;
    Promise.resolve(live?.stop()).finally(() => pipeline?.dispose());
    while (this.closers.length) this.closers.pop()();
    this.overlay?.getContext('2d').clearRect(0, 0, this.overlay.width, this.overlay.height);
  }
}
