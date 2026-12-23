// Biến việc gửi nhận message với Worker thành các hàm async: gọi -> chờ -> có kết quả hoặc lỗi.

export class WorkerClient {
  constructor(url) {
    this.worker = new Worker(url, { type: 'module' });
    this.waiting = new Map();      // id -> lời hứa đang chờ trả lời
    this.nextId = 0;
    this.worker.onmessage = ({ data }) => {
      const promise = this.waiting.get(data.id);
      if (!promise) return;
      this.waiting.delete(data.id);
      if (data.error) promise.reject(new Error(data.error)); else promise.resolve(data.result);
    };
    this.worker.onerror = (e) => this.rejectAll(new Error(e.message || 'Worker không nạp được'));
  }

  call(type, args, transfer = []) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.waiting.set(id, { resolve, reject });
      this.worker.postMessage({ id, type, args }, transfer);
    });
  }

  /** Tắt hẳn Worker là cách chắc chắn nhất để trả lại toàn bộ RAM và bộ nhớ GPU. */
  dispose() {
    this.worker.terminate();
    this.rejectAll(new Error('Worker đã đóng'));
  }

  rejectAll(err) {
    for (const { reject } of this.waiting.values()) reject(err);
    this.waiting.clear();
  }
}

/** Phía Worker: nối tên message với hàm xử lý. */
export function serve(handlers) {
  self.onmessage = async ({ data: { id, type, args } }) => {
    try {
      self.postMessage({ id, result: await handlers[type](args) });
    } catch (err) {
      self.postMessage({ id, error: err?.message ?? String(err) });
    }
  };
}
