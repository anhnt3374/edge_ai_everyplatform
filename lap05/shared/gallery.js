// Danh sách người quen: tên + vector 128 số. Lưu trong IndexedDB nên F5 không mất, và KHÔNG rời máy.

const DB = 'lap05-gallery', STORE = 'people';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'name' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(mode, action) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = action(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** people: [{ name, vector: Float32Array đã chuẩn hóa }]. Trùng tên thì ghi đè. */
export const savePeople = (people) => run('readwrite', (s) => { for (const p of people) s.put(p); });
export const loadPeople = () => run('readonly', (s) => s.getAll());
export const clearPeople = () => run('readwrite', (s) => s.clear());

export function normalize(vector) {
  const length = Math.hypot(...vector) || 1;
  return Float32Array.from(vector, (v) => v / length);
}

/** Người giống nhất. Vector đã chuẩn hóa nên cosine chỉ còn là tổng các tích. */
export function findBest(vector, people) {
  let best = { name: null, score: -1 };
  for (const p of people) {
    let score = 0;
    for (let i = 0; i < vector.length; i++) score += vector[i] * p.vector[i];
    if (score > best.score) best = { name: p.name, score };
  }
  return best;
}
