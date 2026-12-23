// Chia lượt cho nhiều camera dùng chung một model.

export class RoundRobin {
  /** minInterval: một camera không được chạy dày hơn mức này (ms), để dành sức cho camera khác. */
  constructor(count, minInterval = 100) {
    this.count = count;
    this.minInterval = minInterval;
    this.last = count - 1;
    this.ranAt = new Array(count).fill(-Infinity);
  }

  /**
   * Chọn camera kế tiếp, bắt đầu từ camera ngay SAU camera vừa chạy. Nếu luôn bắt đầu từ camera 0
   * thì khi máy quá tải, camera cuối sẽ không bao giờ tới lượt.
   * ready(i): camera i có frame mới không. Trả về -1 nếu chưa có việc gì.
   */
  next(ready, now) {
    for (let step = 1; step <= this.count; step++) {
      const i = (this.last + step) % this.count;
      if (now - this.ranAt[i] < this.minInterval || !ready(i)) continue;
      this.last = i;
      this.ranAt[i] = now;
      return i;
    }
    return -1;
  }
}
