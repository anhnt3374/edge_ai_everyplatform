# AI in Web (Browser Edge AI) — Lộ trình Tự học & Thực hành

> **Mục tiêu dự án:** Xây dựng hệ thống AI chạy trực tiếp trên trình duyệt cho **màn hình giám sát** (kéo luồng RTSP/URL video, chạy WebGPU / WASM), làm chủ cả **mô hình** (Face Det/Rec, Person Det, Human Attribute, Vehicle/License Plate) và **ứng dụng**, đóng gói gọn để bơm dữ liệu vào app **FLOW**.

---

## Nguyên tắc thực hành xuyên suốt
- **Luôn đo trước khi tối ưu:** Mỗi Lab nên có HUD hiển thị `Decode ms | Pre ms | Infer ms | Post ms | FPS | RAM`.
- **Chống Memory Leak trên Web AI:** Mọi `VideoFrame` phải gọi `.close()`, mọi `ort.Tensor` (nhất là GPU tensor) phải gọi `.dispose()`.
- **Ưu tiên stack hiện đại:** `WebCodecs + Web Worker + ONNX Runtime Web (WebGPU -> WASM fallback)` (tránh các hướng dẫn cũ dựa trên WebGL / TF.js).

---

## Giai đoạn 1: Hệ điều hành Trình duyệt & Luồng Video (Tuần 1)
**Mục tiêu hiểu bản chất:** Nắm cơ chế Main Thread vs Web Worker, zero-copy Transferables, đọc frame độ trễ thấp và cầu nối đưa RTSP lên trình duyệt.

### Tài liệu & từ khóa cần đọc
- [ ] **MDN**: `Web Workers API`, `OffscreenCanvas`, `Transferable objects` (`ArrayBuffer`, `VideoFrame`)
- [ ] **MDN**: `SharedArrayBuffer` và 2 HTTP headers `Cross-Origin-Opener-Policy` (COOP) / `Cross-Origin-Embedder-Policy` (COEP)
- [ ] **MDN**: `WebCodecs API` (`VideoFrame`), `HTMLVideoElement.requestVideoFrameCallback()`
- [ ] **go2rtc** hoặc **MediaMTX** docs: chuyển tiếp `RTSP -> WebRTC (WHEP)` và `MSE` (không transcode nặng)

### Bài thực hành
- [ ] **Lab 1.1 — Cầu nối RTSP:** Cài `go2rtc` (hoặc `MediaMTX`), kéo 1 nguồn RTSP (hoặc dùng FFmpeg đẩy MP4 thành RTSP giả lập) và phát lên `<video>` trong trình duyệt qua **WebRTC**. So sánh độ trễ thực tế với **MSE / HLS**.
- [ ] **Lab 1.2 — Main Thread vs Worker & Zero-Copy:** Đọc video 30 FPS và giả lập xử lý nặng ~40ms/frame theo 2 cách:
  1. Đọc pixel bằng `canvas.getImageData()` ngay trên Main Thread.
  2. Transfer `VideoFrame` sang **Web Worker** và vẽ lên `OffscreenCanvas`.
  - *Kiểm chứng:* Ghi trace bằng **Chrome DevTools → Performance** để thấy sự khác biệt về độ mượt UI và frame drop.

---

## Giai đoạn 2: Web AI Runtime — ONNX Runtime Web, WebGPU vs WASM (Tuần 2)
**Mục tiêu hiểu bản chất:** Hiểu cách file `.onnx` chạy bên trong trình duyệt, khác biệt giữa WebGPU và WASM (SIMD + Threads), phát hiện node bị fallback CPU và cơ chế cache model.

### Tài liệu & từ khóa cần đọc
- [ ] **ONNX Runtime Web Docs**: Execution Providers (`webgpu`, `wasm`), `ort.env.wasm` (`numThreads`, `simd`, `proxy`)
- [ ] **ONNX Runtime Web Docs**: Session options (`graphOptimizationLevel`) và `enableProfiling`
- [ ] **MDN**: `Cache API` và `Origin Private File System (OPFS)` để lưu file `.onnx` offline

### Bài thực hành
- [ ] **Lab 2.1 — Benchmark 1 Detector thực tế:** Export `YOLOv8n` / `YOLOv11n` (Person/Vehicle) hoặc `YuNet` (Face) sang ONNX (`opset 17`, static shape). Chạy trong Web Worker với 3 cấu hình:
  1. `wasm` (1 thread)
  2. `wasm` (multi-thread — đã bật COOP/COEP)
  3. `webgpu`
  - *Kiểm chứng:* Ghi lại bảng số liệu ở phần **Nhật ký Benchmark** bên dưới.
- [ ] **Lab 2.2 — Soi Operator bị Fallback CPU:** Bật profiler của `onnxruntime-web`, kiểm tra có node nào bị đẩy từ GPU về CPU không (thường là NMS hoặc dynamic shape). So sánh thời gian giữa để NMS trong graph ONNX vs viết NMS bằng JS/TS.
- [ ] **Lab 2.3 — Cache model cục bộ:** Lưu `.onnx` vào OPFS / Cache API. Kiểm tra tab **Network** trong DevTools để xác nhận lần F5 thứ 2 không tải lại weights từ mạng.

---

## Giai đoạn 3: Tối ưu Tiền xử lý — WebGPU Compute Shader & WASM (Tuần 3)
**Mục tiêu hiểu bản chất:** Tránh nút thắt copy GPU ↔ CPU ở bước tiền xử lý (resize, letterbox, RGB/NCHW, normalize) bằng cách giữ tensor trên GPU hoặc dùng WASM.

### Tài liệu & từ khóa cần đọc
- [ ] **WebGPU Fundamentals** (`webgpufundamentals.org`): *Compute Shaders (WGSL)*, *Storage Buffers*, `importExternalTexture` (đọc trực tiếp từ `VideoFrame`)
- [ ] **ONNX Runtime Web Docs**: `IOBinding` và `ort.Tensor.fromGpuBuffer()` (zero-readback từ preprocess GPU thẳng vào inference)
- [ ] **Emscripten** (C++) hoặc **wasm-pack** (Rust): compile 1 module xử lý ảnh / NMS / Tracker sang `.wasm`

### Bài thực hành
- [ ] **Lab 3.1 — Cuộc đua Preprocess `[1, 3, 640, 640]`:** So sánh thời gian chuẩn bị input tensor từ `VideoFrame` theo 3 cách:
  1. `OffscreenCanvas` + vòng lặp JS thuần (CPU).
  2. Hàm preprocess / NMS C++ biên dịch sang WASM SIMD (CPU).
  3. WGSL Compute Shader đọc texture từ `VideoFrame` → ghi ra `GPUBuffer` NCHW → truyền thẳng vào `ort.Tensor.fromGpuBuffer()` (Zero-readback GPU).
  - *Kiểm chứng:* Đo % giảm tổng độ trễ (end-to-end) so với Lab 2.1.

---

## Giai đoạn 4: Tối ưu Mô hình (Model Side) cho Trình duyệt (Tuần 4)
**Mục tiêu hiểu bản chất:** Biết chọn kiến trúc nhẹ, fine-tune, simplify graph và quantize phù hợp giữa dung lượng tải mạng (MB), accuracy và tốc độ WebGPU/WASM.

### Tài liệu & từ khóa cần đọc
- [ ] **ONNX Graph**: `onnxslim` / `onnx-simplifier`, ảnh hưởng của static shape vs dynamic batch
- [ ] **Quantization cho Web**:
  - **FP16** (`onnxconverter_common.float16`) — tối ưu cho **WebGPU** (giảm 50% size, gần như không rớt accuracy)
  - **INT8 (PTQ / QAT / QDQ)** (`onnxruntime.quantization`) — tối ưu cho **WASM CPU**
- [ ] **Nhóm model tham khảo theo bài toán:**
  - *Face:* `SCRFD-500M` / `YuNet` (det + 5 landmarks) → `MobileFaceNet` / `EdgeFace` / `GhostFaceNet`
  - *Person + Human Attribute:* `YOLO11n` / `NanoDet` → `PP-LCNet` / `MobileNetV3-Small` (PA100K / PETA)
  - *Vehicle + License Plate (VN):* Vehicle Det → LP Det (`YOLO-nano`) → `LPRNet` / `PP-OCRv4 Mobile` (xử lý cả biển 1 dòng & 2 dòng)

### Bài thực hành
- [ ] **Lab 4.1 — Ma trận FP32 vs FP16 vs INT8:** Xuất 3 phiên bản cho 1 Detector + 1 Classifier/Embedding model. Đo trên tập ~50 ảnh mẫu: kích thước file (MB), FPS WebGPU, FPS WASM, và độ lệch kết quả (mAP hoặc cosine similarity).
- [ ] **Lab 4.2 — Fine-tune 1 model thực chiến:** Chọn 1 bài (gợi ý: **Human Attribute** cơ bản hoặc **Biển số xe VN**), fine-tune backbone nhẹ, export ONNX FP16 static shape và chạy thử trên pipeline trình duyệt của bạn.

---

## Giai đoạn 5: Pipeline Đa tầng (Multi-stage) & Tracking (Tuần 5)
**Mục tiêu hiểu bản chất:** Kết hợp nhiều model mà vẫn giữ FPS cao nhờ Tracking, chạy Stage 2 chọn lọc và quản lý ngân sách tính toán (compute budget).

### Tài liệu & từ khóa cần đọc
- [ ] Thuật toán **SORT / ByteTrack** (Kalman Filter + IoU matching)
- [ ] Biến đổi **Affine / Similarity Transform** (căn chỉnh 5 facial landmarks về ảnh `112x112`)
- [ ] Tìm kiếm vector cục bộ (**Cosine Similarity** trên `Float32Array`) + lưu gallery trong **IndexedDB**

### Bài thực hành
- [ ] **Lab 5.1 — Xây dựng 1 chuỗi Multi-stage hoàn chỉnh** (chọn 1 nhánh làm trước, nhánh còn lại làm sau):
  - *Nhánh A (Face):* `SCRFD/YuNet` (mỗi 2 frame) → `Tracker` → chỉ chạy `Affine Align + MobileFaceNet` khi có `track_id` mới hoặc ảnh mặt nét hơn → so khớp gallery ~100 người trên IndexedDB.
  - *Nhánh B (Xe & Biển số):* `Vehicle Det` → `Tracker` → crop vùng xe chạy `LP Det` → `LP OCR` + **voting chuỗi biển số** qua nhiều frame của cùng 1 `track_id`.
- [ ] **Lab 5.2 — Kiểm soát tải cảnh đông:** So sánh FPS khi khung hình có 1–2 đối tượng vs 10+ đối tượng. Bổ sung cơ chế **budget limit** (tối đa xử lý `K` đối tượng Stage 2 mỗi frame theo độ ưu tiên) để giữ FPS ổn định.

---

## Giai đoạn 6: Màn hình Giám sát Bền bỉ & Tích hợp FLOW (Tuần 6)
**Mục tiêu hiểu bản chất:** Đảm bảo hệ thống mở giám sát nhiều giờ không leak RAM/VRAM, chạy nhiều luồng camera ổn định, tự phục hồi khi rớt mạng/GPU và nối sạch vào **FLOW**.

### Tài liệu & từ khóa cần đọc
- [ ] **Screen Wake Lock API** (`navigator.wakeLock`)
- [ ] Xử lý **`device.lost`** của WebGPU & **WebRTC ICE reconnect**
- [ ] **PWA Web App Manifest** (chạy standalone / fullscreen kiosk)

### Bài thực hành
- [ ] **Lab 6.1 — Stress Test 4 Camera & Săn Memory Leak:** Mở đồng thời 4 luồng video/RTSP trên cùng màn hình, đẩy chung vào **1 Inference Worker** điều phối kiểu round-robin (mỗi cam ~5–10 FPS). Mở **Chrome Task Manager (`Shift + Esc`)** theo dõi RAM/GPU Memory trong 30 phút.
  - *Thử nghiệm cố ý:* Tạm bỏ `videoFrame.close()` hoặc `tensor.dispose()` để quan sát tốc độ tăng RAM, sau đó sửa lại để đồ thị RAM đi ngang ổn định.
- [ ] **Lab 6.2 — Đóng gói FLOW Adapter (`FlowBridge`):** Tách hoàn toàn lớp phát sự kiện JSON (`camera_id`, `timestamp`, `tracks`, `identity` / `attributes` / `plate`, `metrics`) khỏi logic AI/UI, rồi nối thử vào app **FLOW**.

---

## Nhật ký Benchmark (Tự điền trong quá trình làm Lab)

| Lab / Model | Precision | Size (MB) | Backend (WebGPU / WASM) | Input | Cold Start (ms) | Pre (ms) | Infer (ms) | Post (ms) | FPS | Thiết bị / Trình duyệt |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| _VD: YOLO11n_ | _FP16_ | _5.4_ | _WebGPU_ | _640x640_ | | | | | | |
| | | | | | | | | | | |
