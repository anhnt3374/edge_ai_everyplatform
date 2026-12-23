// Chạy: node --test lap05/test/    Mỗi test cũng là một ví dụ nhỏ về cách dùng.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Kalman1D, Tracker } from '../shared/tracker.js';
import { similarityTransform } from '../shared/align.js';
import { findBest, normalize } from '../shared/gallery.js';
import { PlateVoter } from '../shared/vote.js';
import { meanAveragePrecision, cosine } from '../../lap04/shared/metrics.js';

const box = (x, y, score = 0.9, cls = 0, size = 50) => ({ x1: x, y1: y, x2: x + size, y2: y + size, score, cls });

test('Kalman học được tốc độ rồi tự đoán vị trí khi không có phép đo', () => {
  const k = new Kalman1D(0, 2);
  for (let i = 1; i <= 20; i++) { k.predict(0.1); k.update(i * 10); }   // đi 100 px mỗi giây
  assert.ok(Math.abs(k.v - 100) < 3);
  k.predict(0.5);
  assert.ok(Math.abs(k.x - 250) < 5);
});

test('Tracker giữ nguyên ID khi vật di chuyển, kể cả khi hai vật đi ngang nhau', () => {
  const tr = new Tracker();
  let out;
  for (let i = 0; i <= 20; i++) out = tr.update([box(i * 10, 0), box(200 - i * 10, 40)], i * 0.1);
  assert.equal(out.length, 2);
  const byId = Object.fromEntries(out.map((k) => [k.id, Math.round(k.box.x1)]));
  assert.ok(Math.abs(byId[1] - 200) < 6 && Math.abs(byId[2] - 0) < 6, JSON.stringify(byId));
});

test('Tracker: bị che vài frame vẫn giữ ID, mất quá lâu thì cấp ID mới', () => {
  const tr = new Tracker({ maxLost: 1 });
  for (let i = 0; i < 10; i++) tr.update([box(i * 5, 0)], i * 0.1);
  for (let i = 10; i < 15; i++) tr.update([], i * 0.1);
  assert.equal(tr.update([box(75, 0)], 1.5)[0].id, 1);
  tr.update([], 3); tr.update([box(75, 0)], 3.1);
  assert.equal(tr.update([box(75, 0)], 3.2)[0].id, 2);
});

test('Tracker: box điểm thấp nối được ID cũ nhưng không tạo ID mới', () => {
  const tr = new Tracker();
  tr.update([box(0, 0)], 0); tr.update([box(0, 0)], 0.1);
  assert.equal(tr.update([box(2, 0, 0.3), box(300, 0, 0.3)], 0.2).length, 1);
  assert.equal(tr.tracks.length, 1);
});

test('Tracker không ghép hai loại vật thể khác nhau', () => {
  const tr = new Tracker({ minHits: 1 });
  tr.update([box(0, 0, 0.9, 2)], 0);
  tr.update([box(0, 0, 0.9, 5)], 0.1);
  assert.equal(tr.tracks.length, 2);
});

test('Căn mặt: xoay, phóng to và dịch rồi vẫn đưa về đúng khuôn mẫu', () => {
  const target = [[0, 0], [10, 0], [5, 5], [2, 9], [8, 9]];
  const [cos, sin] = [Math.cos(0.4) * 3, Math.sin(0.4) * 3];
  const moved = target.map(([x, y]) => [cos * x - sin * y + 40, sin * x + cos * y - 7]);
  const [a, b, c, d, e, f] = similarityTransform(moved, target);
  moved.forEach(([x, y], i) => {
    assert.ok(Math.hypot(a * x + c * y + e - target[i][0], b * x + d * y + f - target[i][1]) < 1e-9);
  });
});

test('Tìm người giống nhất', () => {
  const people = [{ name: 'A', vector: normalize([1, 0, 0]) }, { name: 'B', vector: normalize([1, 1, 0]) }];
  const best = findBest(normalize([2, 2, 0.1]), people);
  assert.equal(best.name, 'B');
  assert.ok(best.score > 0.99);
});

const read = (text, scores = 0.9) => [...text].map((char, i) => ({ char, score: Array.isArray(scores) ? scores[i] : scores }));

test('Bỏ phiếu: một lần đọc sai không làm hỏng kết quả', () => {
  const v = new PlateVoter();
  v.add(read('18A41083'));
  v.add(read('18A41088', [0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.4]));
  const r = v.add(read('18A41083'));
  assert.deepEqual(r, { text: '18A41083', reads: 3, sure: true });
});

test('Bỏ phiếu: bỏ qua chuỗi không giống biển số, không chốt khi còn phân vân', () => {
  const v = new PlateVoter();
  v.add(read('ABC')); v.add(read('18A41083')); v.add(read('18A41088')); v.add(read('18A41088'));
  assert.equal(v.reads.length, 3);
  assert.equal(new PlateVoter().result().sure, false);
  const tie = new PlateVoter({ minReads: 2 });
  tie.add(read('18A41083'));
  assert.equal(tie.add(read('18A41088')).sure, false);
});

test('mAP: đúng hết = 1, sai hết = 0, nhận nhầm điểm cao thì bị trừ', () => {
  const truth = [[box(0, 0), box(200, 0)]];
  assert.equal(meanAveragePrecision([[box(0, 0), box(200, 0)]], truth), 1);
  assert.equal(meanAveragePrecision([[]], truth), 0);
  // Box sai đứng đầu bảng: precision ở mọi mức recall đều giảm còn 2/3.
  const ap = meanAveragePrecision([[box(500, 0, 0.99), box(0, 0, 0.9), box(200, 0, 0.8)]], truth);
  assert.ok(Math.abs(ap - 2 / 3) < 1e-9);
  // Hai box cùng trúng một vật thể thì chỉ được tính một.
  assert.equal(meanAveragePrecision([[box(0, 0, 0.9), box(1, 0, 0.8)]], truth), 0.5);
  assert.ok(Math.abs(cosine([1, 0], [1, 1]) - Math.SQRT1_2) < 1e-9);
});

test('Tracker: máy chậm, hai lần tìm cách nhau 0,5 giây, vật vẫn hiện liên tục', () => {
  const tracker = new Tracker();
  const box = (x) => ({ x1: x, y1: 0, x2: x + 100, y2: 100, score: 0.9, cls: 0 });
  tracker.update([box(0)], 0);
  tracker.update([box(5)], 0.5);
  assert.equal(tracker.predict(0.95).length, 1);        // chưa tìm lại, nhưng lần tìm gần nhất vẫn thấy
  assert.equal(tracker.update([], 1.0).length, 0);      // tìm lại mà không thấy, và đã mất quá 0,3 giây
});
