"""Export YOLO11n sang ONNX: một bản không NMS, một bản có NMS nằm trong graph."""
import shutil
from pathlib import Path

from ultralytics import YOLO

OUT = Path(__file__).resolve().parent.parent / "models"

# Ultralytics luôn ghi ra yolo11n.onnx, nên export bản NMS trước rồi đổi tên.
for nms, name in [(True, "yolo11n-nms.onnx"), (False, "yolo11n.onnx")]:
    # Nạp lại model mỗi lần vì export() sửa trực tiếp lên model.
    model = YOLO(OUT / "yolo11n.pt")
    # dynamic=False: input luôn là [1,3,640,640], ORT tính trước được shape của mọi node.
    path = model.export(format="onnx", imgsz=640, opset=17, dynamic=False, simplify=True,
                        nms=nms, conf=0.25, iou=0.45, max_det=100)
    if Path(path).resolve() != (OUT / name).resolve():
        shutil.move(path, OUT / name)
    print("->", OUT / name)
