export const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

export async function fetchBuffer(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Không tải được ${url} (${res.status}). Đã chạy scripts/setup.sh chưa?`);
  return res.arrayBuffer();
}

export async function loadTestImage() {
  return createImageBitmap(new Blob([await fetchBuffer('/models/bus.jpg')]));
}

/** Chạy detect() nhiều lần trên cùng 1 ảnh, trả về trung vị từng bước. */
export async function measure(detector, bitmap, rounds, onProgress = () => {}) {
  const runs = [];
  for (let i = 0; i < rounds; i++) {
    runs.push(await detector.detect(new VideoFrame(bitmap, { timestamp: 0 })));
    onProgress(i + 1);
  }
  const mid = (key) => median(runs.map((r) => r[key]));
  return {
    pre: mid('pre'), infer: mid('infer'), post: mid('post'),
    total: median(runs.map((r) => r.pre + r.infer + r.post)),
    boxes: runs.at(-1).boxes,
  };
}

export function addRow(tbody, cells) {
  const tr = tbody.insertRow();
  for (const text of cells) tr.insertCell().textContent = text;
}
