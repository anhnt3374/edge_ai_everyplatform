"""Sinh ảnh biển số xe Việt Nam giả, kèm nhãn đúng.

Vì sao dùng ảnh giả: gom và gán nhãn hàng chục nghìn biển thật rất tốn công, lại là dữ liệu cá nhân.
Ảnh giả thì nhãn luôn đúng 100% và muốn bao nhiêu cũng có. Đổi lại phải làm nó "xấu" giống thật
(nghiêng, mờ, bẩn, chói), nếu không model chỉ đọc được ảnh giả. Kỹ thuật này gọi là domain randomization.
"""
import random
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

H, W = 96, 192                    # cỡ ảnh đưa vào model (cao, rộng)
CHARS = "0123456789ABCDEFGHKLMNPRSTUVXYZ"   # biển VN không dùng I, J, O, Q, W
BLANK = len(CHARS)                # ký hiệu "ô trống"
SLOTS = 9                         # biển dài nhất: 2 số tỉnh + 2 ký tự sê-ri + 5 số
CELL = {"-": 0.45, ".": 0.3}       # dấu gạch và dấu chấm hẹp hơn một ô chữ

FONTS = [str(p) for p in sorted((Path(__file__).parent / "fonts").glob("*.ttf"))]
# (nền, chữ): xe cá nhân, xe kinh doanh vận tải, xe cơ quan nhà nước
COLORS = [((235, 235, 235), (25, 25, 25))] * 8 + [((235, 190, 40), (25, 25, 25)), ((30, 70, 160), (235, 235, 235))]


def random_text(rng):
    """Trả về (dòng trên, dòng dưới) hoặc (cả biển, None) nếu là biển dài 1 dòng."""
    letters = CHARS[10:]
    province = f"{rng.randint(11, 99)}"
    digits = "".join(rng.choices("0123456789", k=5 if rng.random() < 0.9 else 4))
    tail = f"{digits[:3]}.{digits[3:]}" if len(digits) == 5 else digits
    kind = rng.random()
    if kind < 0.45:               # xe máy, 2 dòng: 59-L1 / 006.64
        series = rng.choice(letters) + (rng.choice("123456789") if rng.random() < 0.8 else rng.choice(letters))
        return f"{province}-{series}", tail
    series = rng.choice(letters) if rng.random() < 0.92 else rng.choice(["LD", "DA", "NG", "KT"])
    if kind < 0.65:               # ô tô biển vuông, 2 dòng: 74A / 005.11
        return f"{province}{series}", tail
    return f"{province}{series}-{tail}", None   # ô tô biển dài: 18A-410.83


def label_of(lines):
    """'59-L1','006.64' -> '59L100664': bỏ dấu gạch và dấu chấm vì chúng không mang thông tin."""
    return "".join(c for c in "".join(x or "" for x in lines) if c in CHARS)


def load_font(path, rng):
    font = ImageFont.truetype(path, 120)
    if Path(path).stem in ("Oswald", "RobotoCondensed", "Antonio"):
        font.set_variation_by_axes([rng.randint(450, 700)])     # font biến thiên: đổi độ đậm
    return font


def units(text):
    """Bề rộng của dòng chữ, tính bằng số ô."""
    return sum(CELL.get(c, 1) for c in text)


def draw_cells(img, text, box, font, color, rng):
    """Vẽ như biển thật: mỗi ký tự nằm trong một ô rộng BẰNG NHAU. Vì vậy số 1 hẹp và hai bên trống nhiều."""
    bx, by, bw, bh = box
    step = bw / units(text)
    fill, one = rng.uniform(0.70, 0.92), rng.uniform(0.35, 0.65)     # chữ chiếm bao nhiêu phần ô
    dot_y = rng.uniform(0.5, 0.92)
    x = float(bx)
    for c in text:
        cell = CELL.get(c, 1) * step
        w = cell * fill * (one if c == "1" else 1)
        h, y = (bh, by) if c in CHARS else (bh * 0.11, by + bh * (0.45 if c == "-" else dot_y - 0.05))
        left, top, right, bottom = font.getbbox(c)
        glyph = Image.new("L", (right - left, bottom - top), 0)
        ImageDraw.Draw(glyph).text((-left, -top), c, font=font, fill=255)
        size = max(1, round(w)), max(1, round(h))
        img.paste(Image.new("RGB", size, color), (round(x + (cell - w) / 2), round(y)), glyph.resize(size, Image.BILINEAR))
        x += cell


def draw_line(img, text, box, font, color, rng):
    """Vẽ kiểu chữ in thường (ký tự rộng hẹp khác nhau) rồi kéo giãn cho vừa khít ô box = (x, y, rộng, cao)."""
    spacing = rng.randint(0, 14)
    widths = [font.getlength(c) for c in text]
    canvas = Image.new("L", (int(sum(widths) + spacing * len(text)) + 20, 200), 0)
    d, x = ImageDraw.Draw(canvas), 10
    for c, w in zip(text, widths):
        d.text((x, 20), c, font=font, fill=255)
        x += w + spacing
    canvas = canvas.crop(canvas.getbbox())
    bx, by, bw, bh = box
    img.paste(Image.new("RGB", (bw, bh), color), (bx, by), canvas.resize((bw, bh), Image.BILINEAR))


def render(lines, rng):
    """Vẽ biển phẳng, sạch. Tỷ lệ khung theo biển thật."""
    top, bottom = lines
    bg, fg = rng.choice(COLORS)
    shade = rng.uniform(0.75, 1.05)
    bg = tuple(int(min(255, c * shade + rng.uniform(-10, 10))) for c in bg)
    font = load_font(rng.choice(FONTS), rng)
    cells = rng.random() < 0.75                               # phần còn lại vẽ kiểu khác cho đa dạng
    draw = draw_cells if cells else draw_line
    ph = 200
    pw = int(ph * (rng.uniform(4.0, 4.7) if bottom is None else rng.uniform(1.25, 1.5)))
    img = Image.new("RGB", (pw, ph), bg)
    m = int(ph * rng.uniform(0.05, 0.12))                     # lề
    if bottom is None:
        draw(img, top, (m * 2, m * 2, pw - 4 * m, ph - 4 * m), font, fg, rng)
    else:
        lh = (ph - 3 * m) // 2
        inset = int(pw * rng.uniform(0.06, 0.2))              # dòng trên thường ngắn hơn
        if cells:                                             # ô dòng trên rộng gần bằng ô dòng dưới
            wide = (pw - 2 * m) * min(1, units(top) / units(bottom) * rng.uniform(0.95, 1.2))
            inset = int((pw - wide) / 2)
        draw(img, top, (inset, m, pw - 2 * inset, lh), font, fg, rng)
        draw(img, bottom, (m, 2 * m + lh, pw - 2 * m, lh), font, fg, rng)
    if rng.random() < 0.7:
        ImageDraw.Draw(img).rectangle((2, 2, pw - 3, ph - 3), outline=fg, width=rng.randint(1, 5))
    plate = np.array(img)
    if rng.random() < 0.4:                                    # khung kim loại hoặc nhựa quanh biển
        w, c = rng.randint(4, 14), rng.randint(20, 210)
        plate = cv2.copyMakeBorder(plate, w, w, w, w, cv2.BORDER_CONSTANT, value=(c, c, c))
    return plate


def degrade(plate, rng):
    """Đặt biển lên nền ngẫu nhiên rồi làm xấu như camera thật. Trả về ảnh H x W x 3."""
    ph, pw = plate.shape[:2]
    # 1. Méo phối cảnh: 4 góc của biển bị xê dịch, phần hở ra là nền xe.
    pad = rng.uniform(0.02, 0.16)
    jitter = lambda s: rng.uniform(-0.25, 1) * pad * s
    dst = np.float32([[jitter(W), jitter(H)], [W - jitter(W), jitter(H)],
                      [W - jitter(W), H - jitter(H)], [jitter(W), H - jitter(H)]])
    shear = rng.uniform(-0.10, 0.10) * H                      # nghiêng cả biển
    dst += np.float32([[0, -shear], [0, shear], [0, shear], [0, -shear]])
    M = cv2.getPerspectiveTransform(np.float32([[0, 0], [pw, 0], [pw, ph], [0, ph]]), dst)
    noise = np.random.default_rng(rng.getrandbits(32))        # numpy sinh nhiễu nhanh hơn nhiều
    base = noise.normal([rng.randint(0, 200) for _ in range(3)], rng.uniform(5, 40), (H, W, 3))
    warped = cv2.warpPerspective(plate, M, (W, H), flags=cv2.INTER_AREA)
    mask = cv2.warpPerspective(np.full((ph, pw), 255, np.uint8), M, (W, H))[..., None] / 255.0
    img = warped * mask + base * (1 - mask)

    # 2. Ánh sáng: dốc sáng tối chéo qua biển, và vệt chói.
    if rng.random() < 0.6:
        a, b = rng.uniform(0.45, 1.2), rng.uniform(0.45, 1.2)
        gx = np.linspace(a, b, W)[None, :] if rng.random() < 0.5 else np.linspace(a, b, H)[:, None]
        img *= np.broadcast_to(gx, (H, W))[..., None]
    if rng.random() < 0.2:
        glare = np.zeros((H, W), np.float32)
        cv2.circle(glare, (rng.randint(0, W), rng.randint(0, H)), rng.randint(10, 35), 1.0, -1)
        img += cv2.GaussianBlur(glare, (0, 0), 14)[..., None] * rng.uniform(40, 150)
    # 3. Bụi bẩn, đinh ốc.
    for _ in range(rng.randint(0, 4)):
        c = rng.randint(30, 160)
        cv2.circle(img, (rng.randint(0, W), rng.randint(0, H)), rng.randint(1, 4), (c, c, c), -1)
    # 4. Xe ở xa: thu nhỏ rồi phóng lại, mất chi tiết. Nhòe do xe chạy. Nhiễu cảm biến.
    if rng.random() < 0.5:                                    # ống kính lệch nét: nhòe đều mọi hướng
        img = cv2.GaussianBlur(img, (0, 0), rng.uniform(0.5, 2.5))
    if rng.random() < 0.7:                                    # biển ngoài đường thường chỉ rộng 40 tới 90 pixel
        s = rng.uniform(40, 90) / W if rng.random() < 0.6 else rng.uniform(0.45, 0.9)
        img = cv2.resize(cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA), (W, H),
                         interpolation=rng.choice([cv2.INTER_LINEAR, cv2.INTER_CUBIC]))
    if rng.random() < 0.3:
        k = rng.choice([3, 5, 7])
        kernel = np.zeros((k, k), np.float32)
        kernel[k // 2, :] = 1 / k
        img = cv2.filter2D(img, -1, kernel)
    img = img * rng.uniform(0.6, 1.2) + rng.uniform(-20, 20)
    img += noise.normal(0, rng.uniform(0, 12), img.shape)
    img = np.clip(img, 0, 255).astype(np.uint8)
    if rng.random() < 0.5:                                    # vết nén của camera
        img = cv2.imdecode(cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, rng.randint(25, 90)])[1], 1)
    return img


def sample(seed):
    rng = random.Random(seed)
    lines = random_text(rng)
    return degrade(render(lines, rng), rng), label_of(lines)


if __name__ == "__main__":        # xem thử 40 mẫu: python synth.py xem_thu.jpg
    import sys
    grid = [sample(i)[0] for i in range(40)]
    sheet = np.vstack([np.hstack(grid[r * 8:r * 8 + 8]) for r in range(5)])
    cv2.imwrite(sys.argv[1], sheet[..., ::-1])
