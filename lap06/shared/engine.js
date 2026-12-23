// Bộ máy AI tự sống lại. GPU có thể "mất" bất cứ lúc nào: driver bị khởi động lại, máy ngủ dậy,
// hoặc trình duyệt thu hồi vì tab dùng quá nhiều bộ nhớ. Khi đó mọi session và buffer cũ đều hỏng.
import { WorkerClient } from '../../lap02/shared/worker-client.js';
import { backoffMs } from './camera.js';

export class Engine {
  constructor({ url, options, onState = () => {} }) {
    Object.assign(this, { url, options, onState, client: null, restarts: -1, attempt: 0, stopped: false });
  }

  async start() {
    this.onState('đang nạp model');
    const client = new WorkerClient(this.url);
    try {
      await client.call('init', this.options);
    } catch (err) {
      client.dispose();
      if (!this.stopped) this.restart(err);
      return;
    }
    if (this.stopped) return client.dispose();
    this.client = client;
    this.restarts++;
    this.onState('đang chạy');
    // 'lost' chỉ trả lời khi GPU mất. Còn sống thì lời hứa này treo ở đó, không tốn gì.
    client.call('lost').then((why) => this.fail(client, new Error(`mất GPU (${why})`)), () => {});
  }

  /** Trả về null khi máy đang khởi động lại: người gọi chỉ việc bỏ qua frame này. */
  async call(type, args, transfer) {
    const client = this.client;
    if (!client) return null;
    try {
      const result = await client.call(type, args, transfer);
      this.attempt = 0;
      return result;
    } catch (err) {
      this.fail(client, err);
      return null;
    }
  }

  fail(client, err) {
    if (client !== this.client || this.stopped) return;     // lỗi của bộ máy cũ, đã xử lý rồi
    this.client = null;
    client.dispose();                                       // không cứu vãn, bỏ cả Worker cho sạch
    this.restart(err);
  }

  restart(err) {
    const wait = backoffMs(this.attempt++);
    this.onState(`${err.message}, thử lại sau ${wait / 1000} giây`);
    setTimeout(() => this.stopped || this.start(), wait);
  }

  stop() {
    this.stopped = true;
    this.client?.dispose();
    this.client = null;
  }
}
