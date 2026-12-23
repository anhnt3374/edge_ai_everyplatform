// Bỏ phiếu biển số. Đọc một frame dễ sai một ký tự (mờ, chói), nhưng ít khi sai CÙNG một chỗ
// ở nhiều frame. Vì vậy cộng điểm từng ký tự qua các lần đọc rồi mới chốt.

// 2 số tỉnh + 1 hoặc 2 ký tự sê-ri + 4 hoặc 5 số. Vd 18A41083, 59L100664.
const VALID = /^\d{2}[A-Z][A-Z0-9]?\d{4,5}$/;

export class PlateVoter {
  /** minReads: số lần đọc tối thiểu. minShare: ký tự thắng phải chiếm bao nhiêu phần điểm. */
  constructor({ minReads = 3, minShare = 0.6 } = {}) {
    Object.assign(this, { minReads, minShare });
    this.reads = [];
  }

  /** chars: [{ char, score }] cho từng ký tự đọc được. */
  add(chars) {
    // Kết quả không giống biển số thì không cho bỏ phiếu.
    if (VALID.test(chars.map((c) => c.char).join(''))) this.reads.push(chars);
    return this.result();
  }

  result() {
    // 1. Chọn độ dài được nhiều phiếu nhất. Không trộn lần đọc 8 ký tự với lần đọc 9 ký tự,
    //    vì sót một ký tự làm mọi ký tự sau lệch chỗ.
    const byLength = new Map();
    for (const r of this.reads) byLength.set(r.length, [...(byLength.get(r.length) ?? []), r]);
    const group = [...byLength.values()].sort((a, b) => b.length - a.length)[0];
    if (!group) return { text: '', reads: 0, sure: false };

    // 2. Ở mỗi vị trí, cộng điểm cho từng ký tự rồi lấy ký tự cao nhất.
    let text = '', weakest = 1;
    for (let i = 0; i < group[0].length; i++) {
      const points = new Map();
      let total = 0;
      for (const read of group) {
        const { char, score } = read[i];
        points.set(char, (points.get(char) ?? 0) + score);
        total += score;
      }
      const [char, score] = [...points].sort((a, b) => b[1] - a[1])[0];
      text += char;
      weakest = Math.min(weakest, score / total);
    }
    return { text, reads: group.length, sure: group.length >= this.minReads && weakest >= this.minShare };
  }
}
