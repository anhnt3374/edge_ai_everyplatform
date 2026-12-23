#!/usr/bin/env bash
# Chuẩn bị mọi thứ cho Lap 02 tới Lap 06. Chạy 1 lần, khoảng 5 phút. Đứt mạng thì chạy lại, bước nào xong sẽ bỏ qua.
# Cần sẵn: node 22+, uv, ffmpeg, curl. Tốn khoảng 1,8 GB, phần lớn là PyTorch trong .venv.
# (Lap 01 có lệnh cài riêng: lap01/scripts/setup.sh)
set -euo pipefail
cd "$(dirname "$0")/.."
for tool in node uv ffmpeg curl; do command -v $tool >/dev/null || { echo "Thiếu $tool"; exit 1; }; done
node -e 'process.exit(parseInt(process.versions.node) < 22 ? 1 : 0)' || { echo "Cần Node.js 22 trở lên, đang có $(node --version)"; exit 1; }
mkdir -p vendor models/eval

# get <địa chỉ> <file đích> <sha256>: tải rồi kiểm tra đúng file, vì đây là thứ sẽ chạy trên máy bạn.
get() {
  [ -f "$2" ] && return
  echo "Tải $2..."
  curl -fsSL "$1" -o "$2.tmp"
  echo "$3  $2.tmp" | sha256sum -c --quiet || { rm -f "$2.tmp"; echo "File tải về không khớp: $2"; exit 1; }
  mv "$2.tmp" "$2"
}

echo "== 1/5 ONNX Runtime Web"
ORT=https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist
get $ORT/ort.webgpu.min.mjs vendor/ort.webgpu.min.mjs \
  329cd956772397a1aedd668e911195d39afefb182f6fc14aafa4f08ac8d8f379
get $ORT/ort-wasm-simd-threaded.asyncify.mjs vendor/ort-wasm-simd-threaded.asyncify.mjs \
  59cf781530e1a16df2a291d78798e3ec1152467edaec402d6f9599d85047c302
get $ORT/ort-wasm-simd-threaded.asyncify.wasm vendor/ort-wasm-simd-threaded.asyncify.wasm \
  ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec

echo "== 2/5 Model có sẵn"
ZOO=https://github.com/opencv/opencv_zoo/raw/main/models
get $ZOO/face_detection_yunet/face_detection_yunet_2023mar.onnx models/yunet.onnx \
  8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4
get $ZOO/face_recognition_sface/face_recognition_sface_2021dec.onnx models/sface.onnx \
  0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79
get https://github.com/ankandrew/open-image-models/releases/download/assets/yolo-v9-t-384-license-plates-end2end.onnx models/lpdet.onnx \
  888397b96d761c89db40bc9c305838e8652660f5e282c2cadebbe8d2951a77a8
get https://github.com/ultralytics/assets/releases/download/v0.0.0/coco128.zip models/eval/coco128.zip \
  61e5e3028863d8ffc3b81d6a514603954889f0edd5e4b44c4ce60b2da99aeb8e

echo "== 3/5 Python và YOLO11n"
[ -d .venv ] || uv venv -q --python 3.12 .venv
UV_TORCH_BACKEND=cpu uv pip install -q --python .venv/bin/python \
  ultralytics==8.4.254 onnx==1.24.0 onnxslim==0.1.101 onnxruntime==1.32.0 onnxconverter-common
PY=.venv/bin/python
[ -f models/yolo11n.onnx ] && [ -f models/yolo11n-nms.onnx ] || $PY lap02/export.py

echo "== 4/5 Ảnh và video mẫu"
get https://ultralytics.com/images/bus.jpg models/bus.jpg c02019c4979c191eb739ddd944445ef408dad5679acab6fd520ef9d434bfbc63
if [ ! -f models/sample.mp4 ]; then
  # Lia máy lên xuống trên ảnh bus.jpg: có người và xe thật để model nhận diện.
  ffmpeg -hide_banner -loglevel error -y -loop 1 -framerate 30 -i models/bus.jpg -t 12 \
    -vf "scale=1280:-2,crop=1280:720:0:'(ih-oh)*(0.5-0.5*cos(2*PI*t/12))'" \
    -c:v libx264 -preset veryfast -pix_fmt yuv420p -g 30 -movflags +faststart models/_sample.mp4
  mv models/_sample.mp4 models/sample.mp4
fi
$PY scripts/get_samples.py

echo "== 5/5 Các bản nén của model"
[ -f models/eval/faces.json ] || $PY lap04/make_eval.py
[ -f models/yolo11n-int8.onnx ] && [ -f models/sface-int8.onnx ] || $PY lap04/quantize.py
[ -f models/plate-ocr-fp16.onnx ] || (cd lap04/plate && ../../$PY export.py)

echo
echo "Xong. Chạy: npm start   rồi ở terminal khác: ./scripts/chrome.sh"
