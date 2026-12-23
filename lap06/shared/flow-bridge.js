// FlowBridge: cầu nối duy nhất giữa phần AI và app FLOW.
//
// AI chỉ biết gọi publish(). FLOW chỉ biết nhận JSON. Đổi model, đổi giao diện, hay đổi cách truyền
// đều không ảnh hưởng tới bên kia. File này không import gì từ các lab AI, và đó là chủ ý.

export const SCHEMA = 'edge-ai.observation/1';

/** Đổi kết quả của pipeline sang bản tin JSON. Chỉ gửi những gì FLOW cần, không gửi biến nội bộ. */
export function toEvent({ cameraId, sequence, time, size, result, fps }) {
  return {
    schema: SCHEMA,
    camera_id: cameraId,
    sequence,                                     // FLOW nhìn số này để biết có mất bản tin không
    timestamp: new Date(time).toISOString(),
    frame_size: [size.width, size.height],
    tracks: result.tracks.map((k) => ({
      id: String(k.id),
      class: k.className === 'face' ? 'person' : k.className,
      box: [clamp(k.x1, size.width), clamp(k.y1, size.height), clamp(k.x2, size.width), clamp(k.y2, size.height)],
      score: round(k.score),
      ...(k.identity && { identity: { name: k.identity, similarity: round(k.similarity) } }),
      ...(k.plateSure && { plate: { text: k.plate, reads: k.reads } }),    // chỉ gửi biển đã chốt
    })),
    metrics: { process_ms: round(result.totalMs), fps: round(fps), waiting: result.waiting },
  };
}
const round = (v) => Math.round(v * 1000) / 1000;
// Pixel trên khung hình gốc. Vật đang ra khỏi khung thì box dự đoán có thể tràn ra ngoài: cắt lại cho gọn.
const clamp = (v, max) => Math.round(Math.min(max, Math.max(0, v)) * 10) / 10;

export class FlowBridge {
  /**
   * send(events): hàm async gửi một mảng bản tin, ném lỗi nếu thất bại.
   * intervalMs: gửi tối đa một bản tin mỗi khoảng này. FLOW không cần nhận đủ từng frame.
   * maxQueue: mất mạng thì giữ lại bấy nhiêu bản tin, đầy thì bỏ cái CŨ nhất.
   */
  constructor({ cameraId, send, intervalMs = 200, maxQueue = 300, retryMs = 2000 }) {
    Object.assign(this, { cameraId, send, intervalMs, maxQueue, retryMs });
    this.queue = [];
    this.sequence = 0;
    this.lastAt = -Infinity;
    this.sending = false;
    this.closed = false;
    this.stats = { sent: 0, dropped: 0, errors: 0 };
  }

  /** Gọi sau mỗi frame. Trả về ngay, không bao giờ bắt AI phải chờ mạng. */
  publish(result, size, fps, time = Date.now()) {
    if (this.closed || time - this.lastAt < this.intervalMs) return;
    this.lastAt = time;
    this.queue.push(toEvent({ cameraId: this.cameraId, sequence: this.sequence++, time, size, result, fps }));
    if (this.queue.length > this.maxQueue) {
      this.queue.shift();
      this.stats.dropped++;
    }
    this.flush();
  }

  async flush() {
    if (this.sending) return;                     // mỗi lúc chỉ một lượt gửi, để giữ đúng thứ tự
    this.sending = true;
    while (this.queue.length && !this.closed) {
      const batch = this.queue.splice(0, 50);
      try {
        await this.send(batch);
        this.stats.sent += batch.length;
      } catch {
        this.stats.errors++;
        this.queue.unshift(...batch);             // chưa gửi được thì trả lại đầu hàng
        const extra = this.queue.length - this.maxQueue;
        if (extra > 0) { this.queue.splice(0, extra); this.stats.dropped += extra; }
        await new Promise((r) => setTimeout(r, this.retryMs));
      }
    }
    this.sending = false;
  }

  close() { this.closed = true; }
}

// ---------- Các cách truyền ----------

/** Trang AI nằm trong iframe của FLOW. origin: chỉ gửi cho đúng trang này, tránh lộ dữ liệu. */
export const viaPostMessage = (target, origin) => async (events) => target.postMessage({ type: SCHEMA, events }, origin);

/** Gửi qua HTTP tới server của FLOW. */
export const viaHttp = (url) => async (events) => {
  const res = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(events),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
};

/** Gửi cùng lúc nhiều nơi. */
export const viaAll = (...sends) => async (events) => { await Promise.all(sends.map((send) => send(events))); };
