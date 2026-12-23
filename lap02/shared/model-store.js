// Lưu file nặng vào OPFS: ổ đĩa riêng của trang web, người dùng không thấy trong thư mục Downloads.

// Đổi số này khi thay model, nếu không người dùng sẽ kẹt mãi với bản cũ.
const VERSION = 'v1';

const keyOf = (url) => `${VERSION}-${url.replace(/\W+/g, '_')}`;

/** Trả về { buffer, from: 'OPFS' | 'mạng', ms }. */
export async function loadFile(url) {
  const t0 = performance.now();
  const root = await navigator.storage.getDirectory();
  const key = keyOf(url);

  try {
    const file = await (await root.getFileHandle(key)).getFile();
    // createWritable() chỉ ghi thật khi close(), nên mất mạng giữa chừng để lại file 0 byte.
    if (file.size > 0) return { buffer: await file.arrayBuffer(), from: 'OPFS', ms: performance.now() - t0 };
  } catch (err) {
    if (err.name !== 'NotFoundError') throw err;
  }

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Không tải được ${url} (${res.status})`);
  const buffer = await res.arrayBuffer();
  const ms = performance.now() - t0;

  try {
    const writable = await (await root.getFileHandle(key, { create: true })).createWritable();
    await writable.write(buffer);
    await writable.close();
  } catch (err) {
    console.warn('Không lưu được vào OPFS, lần sau sẽ tải lại:', err);   // vd hết dung lượng
  }
  return { buffer, from: 'mạng', ms };
}

export async function clearStore() {
  const root = await navigator.storage.getDirectory();
  const names = [];
  for await (const name of root.keys()) names.push(name);
  await Promise.all(names.map((name) => root.removeEntry(name)));
}
