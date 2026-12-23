"""Chuẩn bị bộ ảnh chấm điểm cho Lab 4.1.

  models/eval/images/*.jpg + labels.json   50 ảnh COCO kèm đáp án (để tính mAP cho YOLO11n)
  models/eval/calib/*.jpg                  60 ảnh KHÁC, dùng để hiệu chỉnh INT8
  models/eval/faces/*.png                  mặt người đã căn thẳng 112x112 (để so embedding)

Ảnh hiệu chỉnh và ảnh chấm điểm phải tách riêng, nếu không điểm INT8 sẽ đẹp hơn thực tế.
"""
import json
import zipfile
from pathlib import Path

import cv2

MODELS = Path(__file__).resolve().parent.parent / "models"
EVAL = MODELS / "eval"
N_TEST, N_CALIB, N_FACES = 50, 60, 40


def main():
    with zipfile.ZipFile(EVAL / "coco128.zip") as z:
        images = sorted(n for n in z.namelist() if n.endswith(".jpg"))
        for sub in ("images", "calib", "faces"):
            (EVAL / sub).mkdir(exist_ok=True)

        labels = {}
        for name in images[:N_TEST]:
            data = z.read(name)
            stem = Path(name).stem
            (EVAL / "images" / f"{stem}.jpg").write_bytes(data)
            h, w = cv2.imdecode(_np(data), 1).shape[:2]
            boxes = []
            try:
                rows = z.read(name.replace("/images/", "/labels/").replace(".jpg", ".txt")).decode().split("\n")
            except KeyError:
                rows = []                       # ảnh không có vật thể nào vẫn hữu ích: bắt lỗi nhận nhầm
            for row in filter(None, rows):
                cls, cx, cy, bw, bh = map(float, row.split())
                boxes.append([int(cls), (cx - bw / 2) * w, (cy - bh / 2) * h, (cx + bw / 2) * w, (cy + bh / 2) * h])
            labels[f"{stem}.jpg"] = boxes
        (EVAL / "labels.json").write_text(json.dumps(labels))

        for name in images[N_TEST:N_TEST + N_CALIB]:
            (EVAL / "calib" / Path(name).name).write_bytes(z.read(name))

        faces = crop_faces([cv2.imdecode(_np(z.read(n)), 1) for n in images]
                           + [cv2.imread(str(p)) for p in sorted((MODELS / "samples/faces").glob("*.jpg"))])
    for i, face in enumerate(faces):
        cv2.imwrite(str(EVAL / "faces" / f"{i:02d}.png"), face)
    (EVAL / "faces.json").write_text(json.dumps([f"{i:02d}.png" for i in range(len(faces))]))
    print(f"{len(labels)} ảnh chấm điểm, {N_CALIB} ảnh hiệu chỉnh, {len(faces)} khuôn mặt")


def _np(data):
    import numpy as np
    return np.frombuffer(data, np.uint8)


def crop_faces(images):
    det = cv2.FaceDetectorYN.create(str(MODELS / "yunet.onnx"), "", (320, 320), 0.8)
    rec = cv2.FaceRecognizerSF.create(str(MODELS / "sface.onnx"), "")
    out = []
    for img in images:
        det.setInputSize((img.shape[1], img.shape[0]))
        _, found = det.detect(img)
        for f in found if found is not None else []:
            if f[2] >= 40:                      # mặt quá nhỏ thì embedding vô nghĩa
                out.append(rec.alignCrop(img, f))
    step = max(1, len(out) // N_FACES)
    return out[::step][:N_FACES]                # rải đều, không lấy hết từ một ảnh


if __name__ == "__main__":
    main()
