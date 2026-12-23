// Phía Main Thread của pipeline.worker.js.
import { WorkerClient } from '../../lap02/shared/worker-client.js';

export class Pipeline extends WorkerClient {
  constructor() { super(new URL('./pipeline.worker.js', import.meta.url)); }

  /** kind: 'face' | 'plate'. ep: 'webgpu' | 'wasm'. options: xem từng pipeline. */
  static async create(kind, ep, options = {}) {
    const p = new Pipeline();
    try {
      await p.call('init', { kind, ep, options });
      return p;
    } catch (err) {
      p.dispose();
      throw err;
    }
  }

  process(frame, t = performance.now() / 1000) { return this.call('process', { frame, t }, [frame]); }
}
