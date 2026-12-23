"""Tạo các bản FP16 và INT8 cho Lab 4.1.

FP32: mỗi trọng số 4 byte.  FP16: 2 byte.  INT8: 1 byte (chỉ có 256 mức giá trị).
"""
import warnings
from pathlib import Path

import cv2
import numpy as np
import onnx
import onnxslim
from onnx import numpy_helper, version_converter
from onnxconverter_common import float16
from onnxruntime.quantization import CalibrationDataReader, QuantFormat, QuantType, quantize_static
from onnxruntime.quantization.shape_inference import quant_pre_process

warnings.filterwarnings("ignore", message="the float32 number")   # số quá nhỏ bị làm tròn, vô hại
MODELS = Path(__file__).resolve().parent.parent / "models"


def yolo_input(path):
    """PHẢI giống hệt bước Pre trong trình duyệt (lap02/shared/yolo.js), nếu không hiệu chỉnh sẽ sai."""
    img = cv2.imread(str(path))[..., ::-1]
    s = min(640 / img.shape[1], 640 / img.shape[0])
    w, h = round(img.shape[1] * s), round(img.shape[0] * s)
    canvas = np.full((640, 640, 3), 114, np.uint8)
    x, y = (640 - w) // 2, (640 - h) // 2
    canvas[y:y + h, x:x + w] = cv2.resize(img, (w, h))
    return (canvas.transpose(2, 0, 1)[None] / 255).astype(np.float32)


def face_input(path):
    return cv2.imread(str(path))[..., ::-1].transpose(2, 0, 1)[None].astype(np.float32)   # SFace nhận 0..255


class Images(CalibrationDataReader):
    """ORT chạy model trên các ảnh này để biết giá trị ở mỗi tầng nằm trong khoảng nào,
    rồi chia khoảng đó thành 256 nấc."""
    def __init__(self, name, paths, load):
        self.items = iter([{name: load(p)} for p in paths])
    def get_next(self): return next(self.items, None)


def tidy(path):
    """SFace xuất từ công cụ cũ nên có 2 vấn đề:
    1. Liệt kê cả trọng số vào danh sách input. ORT vì vậy coi trọng số là thứ có thể thay đổi và không dám
       gộp Conv + BatchNorm. Gỡ ra khỏi input rồi rút gọn graph.
    2. Dùng opset cũ (opset: phiên bản của bộ phép toán ONNX). Lượng tử hóa theo từng kênh cần opset 13 trở lên,
       nếu không trình duyệt báo lỗi "Unrecognized attribute: axis"."""
    model = onnx.load(path)
    weights = {w.name for w in model.graph.initializer}
    old_opset = model.opset_import[0].version < 13
    if not old_opset and not any(i.name in weights for i in model.graph.input):
        return
    keep = [i for i in model.graph.input if i.name not in weights]
    del model.graph.input[:]
    model.graph.input.extend(keep)
    before = len(model.graph.node)
    if old_opset:
        model = version_converter.convert_version(model, 17)
    model = onnxslim.slim(model)
    onnx.save(model, path)
    print(f"dọn {path.name}: {before} -> {len(model.graph.node)} node")


def to_fp16(src, dst):
    model = onnx.load(src)
    # Xóa ghi chú kiểu dữ liệu cũ (vẫn ghi là float32). Không xóa thì ORT báo lỗi kiểu ở node Resize.
    del model.graph.value_info[:]
    # Lưu trọng số ở dạng nhị phân gọn, nếu không file FP16 sẽ to hơn mức phải có.
    for w in model.graph.initializer:
        w.CopyFrom(numpy_helper.from_array(numpy_helper.to_array(w), w.name))
    # keep_io_types: input/output vẫn là float32, để phía JS không phải đổi gì.
    onnx.save(float16.convert_float_to_float16(model, keep_io_types=True), dst)


def to_int8(src, dst, reader, exclude=()):
    clean = MODELS / "_clean.onnx"
    quant_pre_process(src, clean)               # gộp Conv + BatchNorm, suy ra shape
    quantize_static(clean, dst, reader, quant_format=QuantFormat.QDQ, per_channel=True,
                    activation_type=QuantType.QUInt8, weight_type=QuantType.QInt8,
                    nodes_to_exclude=list(exclude))
    clean.unlink()


def detect_head(path):
    """Các node giải mã box ở cuối YOLO11 (model.23): tất cả trừ các Conv."""
    return [n.name for n in onnx.load(path).graph.node if "/model.23/" in n.name and n.op_type != "Conv"]


if __name__ == "__main__":
    calib = sorted((MODELS / "eval/calib").glob("*.jpg"))
    yolo, sface = MODELS / "yolo11n.onnx", MODELS / "sface.onnx"
    tidy(sface)

    to_fp16(yolo, MODELS / "yolo11n-fp16.onnx")
    # Bản "ngây thơ": lượng tử hóa tất cả. Giữ lại để thấy nó hỏng thế nào.
    to_int8(yolo, MODELS / "yolo11n-int8-naive.onnx", Images("images", calib, yolo_input))
    # Bản đúng: chừa phần giải mã ở cuối lại FP32.
    to_int8(yolo, MODELS / "yolo11n-int8.onnx", Images("images", calib, yolo_input), detect_head(yolo))

    to_fp16(sface, MODELS / "sface-fp16.onnx")
    faces = sorted((MODELS / "eval/faces").glob("*.png"))[::4]
    to_int8(sface, MODELS / "sface-int8.onnx", Images("data", faces, face_input))

    for p in sorted([*MODELS.glob("yolo11n*.onnx"), *MODELS.glob("sface*.onnx")]):
        print(f"{p.name:28s} {p.stat().st_size / 1e6:6.1f} MB")
