// Phía Main Thread của detector.worker.js.
import { WorkerClient } from './worker-client.js';

export class Detector extends WorkerClient {
  constructor() { super(new URL('./detector.worker.js', import.meta.url)); }

  /** options: { model: ArrayBuffer, ep: 'wasm' | 'webgpu', threads, nms, profile, wasmBinary } */
  static async create({ ep, threads = 1, nms = false, profile = false, model, wasmBinary }) {
    const d = new Detector();
    try {
      // slice(): giữ lại bản gốc để còn tạo Detector khác từ cùng model.
      const copy = model.slice(0);
      d.info = await d.call('init', { ep, threads, nms, profile, wasmBinary, model: copy }, [copy]);
      return d;
    } catch (err) {
      d.dispose();
      throw err;
    }
  }

  /** Frame được transfer sang Worker, Worker chịu trách nhiệm close(). */
  detect(frame) { return this.call('detect', { frame }, [frame]); }
  endProfile() { return this.call('endProfile'); }
}
