"""Tải ảnh mẫu từ Wikimedia Commons (giấy phép tự do, ghi nguồn trong README) rồi dựng thành video."""
import json
import subprocess
import time
import urllib.parse
import urllib.request
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "models" / "samples"
FACES = {   # NASA, phạm vi công cộng: tên file -> (tên trên Commons, chiều rộng cần lấy)
    "neil-armstrong": ("Neil Armstrong pose.jpg", 1280),
    "buzz-aldrin": ("Buzz Aldrin.jpg", 1280),
    "michael-collins": ("Michael Collins (S69-31742, restoration).jpg", 1280),
    "apollo11": ("Apollo 11 Crew.jpg", 1920),
    "class1996": ("Nasa astronaut class of 1996.jpg", 3840),
}
PLATES = [  # Lê Huỳnh Bộ, CC BY-SA 4.0; ảnh cuối: Tungtm, CC BY-SA 3.0. Kèm đáp án đọc bằng mắt.
    ("Biển Số Xe Nam Định.jpg", "18L111654"), ("Biển Số Xe Tỉnh Gia Lai.jpg", "81L117220"),
    ("Biển số xe Kon Tum.jpg", "82B167176"), ("Biển số xe Nam Định.jpg", "18A41083"),
    ("Biển số xe Nghệ An.jpg", "37L214789"), ("Biển số xe Quảng Nam.jpg", "92C119281"),
    ("Biển số xe bình dương.jpg", "61K42494"), ("Biển số xe tỉnh Bắc Ninh.jpg", "99C12188"),
    ("Biển số xe tỉnh Quảng Trị.jpg", "74A00511"), ("Biển số xe tỉnh Vĩnh Phúc.jpg", "88H111719"),
    ("Biển số xe Đà Nẵng.jpg", "43G118318"), ("Biển số xe Đắk Nông.jpg", "48B110579"),
    ("Biển số xe đồng tháp.jpg", "66F187656"), ("Biển xe TPHCM 5 số.jpg", "59L100664"),
]


def get(url):
    for wait in (2, 4, 8, 16, 0):       # Commons hay báo bận, thử lại vài lần
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "edge-ai-lab-setup/1.0"})
            return urllib.request.urlopen(req, timeout=60).read()
        except OSError:
            if not wait:
                raise
            time.sleep(wait)


def download(title, width, path):
    if path.exists():
        return
    query = urllib.parse.urlencode(dict(action="query", format="json", titles="File:" + title,
                                        prop="imageinfo", iiprop="url", iiurlwidth=width))
    pages = json.loads(get("https://commons.wikimedia.org/w/api.php?" + query))["query"]["pages"]
    path.write_bytes(get(next(iter(pages.values()))["imageinfo"][0]["thumburl"]))
    print("tải", path.name)


def encode(dst, args):
    """Ghi ra file tạm rồi mới đổi tên, để lỡ ffmpeg lỗi giữa chừng thì không để lại file hỏng."""
    tmp = dst.with_name("_" + dst.name)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", *args, "-c:v", "libx264", "-preset", "veryfast",
                    "-pix_fmt", "yuv420p", "-g", "30", "-movflags", "+faststart", tmp], check=True)
    tmp.rename(dst)
    print("dựng", dst.name)


def pan(src, dst, seconds, scale, period, depth):
    """Lia máy qua lại trên một tấm ảnh lớn, tạo cảm giác camera đang quay.
    depth: lia xuống sâu bao nhiêu phần chiều cao (ảnh chân dung thì nhỏ, để không cắt mất mặt)."""
    if dst.exists():
        return
    # loop: thu ảnh đúng 1 lần rồi lặp lại, nhanh hơn nhiều so với thu lại ở mỗi frame.
    vf = (f"scale={scale}:-2,loop=-1:1,setpts=N/30/TB,"
          f"crop=1280:720:'(iw-ow)*(0.5-0.5*cos(2*PI*t/{period}))'"
          f":'(ih-oh)*{depth}*(0.5-0.5*cos(2*PI*t/{period * 0.6}))'")
    encode(dst, ["-i", src, "-vf", vf, "-r", "30", "-t", str(seconds)])


def slideshow(images, dst, seconds=3, gap=1.3):
    """Mỗi ảnh hiện vài giây và rung nhẹ, giống xe lần lượt dừng trước cổng gửi xe.
    gap: khoảng trống giữa hai xe. Thiếu nó thì tracker tưởng biển mới vẫn là chiếc xe cũ."""
    if dst.exists():
        return
    inputs, chains = [], []
    for i, img in enumerate(images):
        inputs += ["-loop", "1", "-framerate", "30", "-t", str(seconds), "-i", img]
        chains.append(f"[{i}]scale=1100:620:force_original_aspect_ratio=decrease,"
                      f"pad=1360:780:(ow-iw)/2:(oh-ih)/2,setsar=1,tpad=stop_duration={gap}[v{i}]")
    graph = (";".join(chains) + ";" + "".join(f"[v{i}]" for i in range(len(images))) + f"concat=n={len(images)}[all];"
             "[all]crop=1280:720:'40+24*sin(2.4*t)':'30+14*sin(3.1*t)'[out]")
    encode(dst, [*inputs, "-filter_complex", graph, "-map", "[out]"])


if __name__ == "__main__":
    (OUT / "faces").mkdir(parents=True, exist_ok=True)
    (OUT / "plates").mkdir(exist_ok=True)
    for name, (title, width) in FACES.items():
        download(title, width, OUT / "faces" / f"{name}.jpg")
    answers = {}
    for i, (title, text) in enumerate(PLATES):
        download(title, 1280, OUT / "plates" / f"{i:02d}.jpg")
        answers[f"{i:02d}.jpg"] = text
    (OUT / "plates.json").write_text(json.dumps(answers, indent=1))

    pan(OUT / "faces/apollo11.jpg", OUT / "apollo11.mp4", 20, 1600, 10, 0.35)
    pan(OUT / "faces/michael-collins.jpg", OUT / "one-face.mp4", 20, 1500, 10, 0.12)
    pan(OUT / "faces/class1996.jpg", OUT / "crowd.mp4", 30, 2600, 15, 0.8)
    slideshow(sorted((OUT / "plates").glob("*.jpg")), OUT / "plates.mp4")
