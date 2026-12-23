"""Đổi model đã huấn luyện sang ONNX (FP32 và FP16), rồi chấm điểm trên ẢNH THẬT.  python export.py"""
import json
import sys
from pathlib import Path

import cv2
import numpy as np
import onnx
import onnxruntime as ort
import onnxslim
import torch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from quantize import to_fp16

from model import PlateOCR, decode
from synth import H, W

ROOT = Path(__file__).resolve().parents[2]
WEIGHTS, MODELS = ROOT / "lap04/weights", ROOT / "models"


def export():
    model = PlateOCR(pretrained=False)
    model.load_state_dict(torch.load(WEIGHTS / "plate-ocr.pt", map_location="cpu"))
    model.eval()
    out = MODELS / "plate-ocr.onnx"
    # Shape cố định [1, 3, 96, 192]: ORT tính trước được mọi thứ, chạy nhanh hơn shape động.
    torch.onnx.export(model, torch.rand(1, 3, H, W), str(out), input_names=["image"], output_names=["logits"],
                      opset_version=17, dynamo=False)
    onnx.save(onnxslim.slim(onnx.load(out)), out)
    to_fp16(out, MODELS / "plate-ocr-fp16.onnx")


def find_plate(session, img):
    """Tìm biển bằng model có sẵn. Không thấy (ảnh chụp quá sát) thì coi cả ảnh là biển."""
    h, w = img.shape[:2]
    s = 384 / max(h, w)
    small = cv2.resize(img, None, fx=s, fy=s)
    dy, dx = (384 - small.shape[0]) // 2, (384 - small.shape[1]) // 2
    pad = np.full((384, 384, 3), 114, np.uint8)
    pad[dy:dy + small.shape[0], dx:dx + small.shape[1]] = small
    out = session.run(None, {"images": (pad[..., ::-1].transpose(2, 0, 1)[None] / 255).astype(np.float32)})[0]
    out = out[out[:, 6] > 0.4]
    if not len(out):
        return img
    x1, y1, x2, y2 = (out[out[:, 6].argmax(), 1:5] - [dx, dy, dx, dy]) / s
    p = 0.04 * (x2 - x1)
    return img[int(max(0, y1 - p)):int(y2 + p), int(max(0, x1 - p)):int(x2 + p)]


def evaluate(name):
    answers = json.loads((MODELS / "samples/plates.json").read_text())
    finder = ort.InferenceSession(MODELS / "lpdet.onnx")
    ocr = ort.InferenceSession(MODELS / name)
    right_plates = right_chars = total_chars = 0
    for file, truth in answers.items():
        crop = cv2.resize(find_plate(finder, cv2.imread(str(MODELS / "samples/plates" / file))), (W, H),
                          interpolation=cv2.INTER_AREA)
        x = (crop[..., ::-1].transpose(2, 0, 1)[None] / 255).astype(np.float32)
        text = decode(torch.from_numpy(ocr.run(None, {"image": x})[0]))[0]
        right_plates += text == truth
        right_chars += sum(a == b for a, b in zip(text, truth))
        total_chars += len(truth)
        print(f"  {file}  đúng: {truth:10s} đọc: {text:10s} {'' if text == truth else '<-- SAI'}")
    print(f"{name}: đúng cả biển {right_plates}/{len(answers)}, đúng ký tự {right_chars}/{total_chars}")


if __name__ == "__main__":
    export()
    for name in ("plate-ocr.onnx", "plate-ocr-fp16.onnx"):
        print(name, f"{(MODELS / name).stat().st_size / 1e6:.2f} MB")
        evaluate(name)
