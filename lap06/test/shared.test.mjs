import test from 'node:test';
import assert from 'node:assert/strict';
import { FlowBridge, toEvent } from '../shared/flow-bridge.js';
import { RoundRobin } from '../shared/round-robin.js';
import { backoffMs } from '../shared/camera.js';
import { toFlowSim } from '../flow-receiver.mjs';

const size = { width: 1280, height: 720 };
const track = { id: 7, className: 'car', x1: 1.23, y1: 2, x2: 30, y2: 40, score: 0.91234, plate: '18A41083', plateSure: true, reads: 4 };
const result = (tracks = [track]) => ({ tracks, totalMs: 50.12345, waiting: 0 });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('Bản tin chỉ chứa biển đã chốt, và đổi được sang định dạng flow-sim', () => {
  const event = toEvent({ cameraId: 'c1', sequence: 0, time: 1767069469100, size, result: result(), fps: 14 });
  assert.deepEqual(event.tracks[0], { id: '7', class: 'car', box: [1.2, 2, 30, 40], score: 0.912, plate: { text: '18A41083', reads: 4 } });
  assert.deepEqual(toFlowSim(event), {
    t: 1767069469.1, frame_size: [1280, 720],
    objects: [{ id: '7', class: 'car', box: [1.2, 2, 30, 40], score: 0.912, attributes: { plate: '18A41083' } }],
  });
  const outside = toEvent({ cameraId: 'c1', sequence: 0, time: 0, size, result: result([{ ...track, x1: -5, y2: 773 }]), fps: 1 });
  assert.deepEqual(outside.tracks[0].box, [0, 2, 30, 720]);
  const unsure = toEvent({ cameraId: 'c1', sequence: 0, time: 0, size, result: result([{ ...track, plateSure: false }]), fps: 1 });
  assert.equal('plate' in unsure.tracks[0], false);
});

test('FlowBridge gửi thưa theo intervalMs, đúng thứ tự', async () => {
  const got = [];
  const b = new FlowBridge({ cameraId: 'c1', send: async (e) => { got.push(...e); }, intervalMs: 200 });
  for (let ms = 0; ms < 1000; ms += 50) b.publish(result(), size, 20, ms);
  await wait(5);
  assert.deepEqual(got.map((e) => e.sequence), [0, 1, 2, 3, 4]);
});

test('FlowBridge mất mạng: giữ lại rồi gửi bù, đầy thì bỏ cái cũ nhất', async () => {
  let online = false;
  const got = [];
  const b = new FlowBridge({
    cameraId: 'c1', intervalMs: 0, maxQueue: 5, retryMs: 5,
    send: async (e) => { if (!online) throw new Error('mất mạng'); got.push(...e); },
  });
  for (let i = 0; i < 12; i++) { b.publish(result(), size, 20, i); await wait(1); }
  online = true;
  await wait(30);
  assert.deepEqual(got.map((e) => e.sequence), [7, 8, 9, 10, 11]);
  assert.equal(b.stats.dropped, 7);
  assert.equal(b.stats.sent, 5);
});

test('Chia lượt công bằng, bỏ qua camera không có hình, không vượt FPS tối đa', () => {
  const rr = new RoundRobin(4, 100);
  const all = () => true;
  assert.deepEqual([0, 1, 2, 3, 4].map((t) => rr.next(all, t)), [0, 1, 2, 3, -1]);
  assert.equal(rr.next(all, 100), 0);
  const busy = new RoundRobin(3, 0);
  assert.deepEqual([1, 2, 3, 4].map((t) => busy.next((i) => i !== 1, t)), [0, 2, 0, 2]);
});

test('Thời gian chờ nối lại tăng dần và có trần', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 10].map(backoffMs), [1000, 2000, 4000, 8000, 15000, 15000]);
});
