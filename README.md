# AI trong trình duyệt: các bài lab

Mục tiêu cuối: một màn hình giám sát mở bằng trình duyệt, nhận camera RTSP, tự nhận diện người, khuôn mặt, xe, biển số **ngay trên máy người xem**, rồi gửi kết quả sang app FLOW. Lộ trình đầy đủ nằm trong [ROADMAP.md](ROADMAP.md).

## Chạy

```bash
lap01/scripts/setup.sh     # 1 lần, cho Lap 01
scripts/setup.sh           # 1 lần, cho Lap 02 tới Lap 06 (khoảng 5 phút, 1,8 GB)

npm start                  # mở server, Ctrl+C để tắt
scripts/chrome.sh          # terminal khác: mở Chromium có bật WebGPU, vào trang mục lục
```

Lap 01 dùng server riêng: chạy `lap01/scripts/run.sh`. Từ Lab 2.1 trở đi, muốn dán link `rtsp://` thì cũng phải để lệnh này chạy.

### Chạy trên máy khác

Model, video mẫu và thư viện **không** nằm trong git vì quá nặng. Clone về rồi chạy hai lệnh `setup.sh` ở trên là có đủ, kể cả model đọc biển số tự huấn luyện (trọng số nằm sẵn trong `lap04/weights/`).

| Cần có sẵn | Ghi chú |
| :-- | :-- |
| Linux | Mới thử trên Pop!_OS 24.04, x86_64. Script cài đặt chưa hỗ trợ Windows và macOS |
| Node.js 22 trở lên, `ffmpeg`, `curl` | |
| [`uv`](https://docs.astral.sh/uv/) | Tự tải Python 3.12 và các thư viện |
| Google Chrome | Hoặc Chromium của Playwright: `npx playwright install chromium` |
| GPU có Vulkan | Không có thì các lab dùng WebGPU sẽ báo lỗi hoặc rất chậm. Trang mục lục cho biết máy có hay không |
| Khoảng 2 GB ổ đĩa và mạng | |

Server chỉ mở trên `127.0.0.1`, nên phải mở trình duyệt **ngay trên máy chạy server**, không xem được từ máy khác trong mạng.

## Học theo thứ tự nào

Mỗi lab trả lời đúng một câu hỏi, và câu trả lời dẫn tới lab kế tiếp.

| Lab | Câu hỏi | Trả lời ngắn (đo trên máy này) |
| :-- | :-- | :-- |
| [1.1](lap01/README.md) | Đưa camera RTSP lên web bằng đường nào ít trễ nhất? | WebRTC 29 ms, MSE 53 ms, HLS 558 ms |
| [1.2](lap01/README.md) | Xử lý nặng ở đâu để trang không đơ? | Trong Web Worker. Nó không làm xử lý nhanh hơn, chỉ giữ trang mượt |
| [2.1](lap02/README.md) | Model thật chạy nhanh cỡ nào? | YOLO11n: CPU 1 thread 295 ms, 4 thread 105 ms, GPU 69 ms |
| [2.2](lap02/README.md) | Phần nào của model không chạy được trên GPU? | NMS, vì số kết quả thay đổi theo ảnh |
| [2.3](lap02/README.md) | Làm sao để F5 không tải lại model? | Lưu vào OPFS |
| [3.1](lap03/README.md) | Chuẩn bị ảnh cho model bằng gì? | GPU: giảm 31% tổng thời gian so với canvas |
| [4.1](lap04/README.md) | Nén model thì mất bao nhiêu độ chính xác? | FP16 gần như không mất. INT8 hợp với CPU, rất tệ trên WebGPU |
| [4.2](lap04/README.md) | Tự huấn luyện model đọc biển số được không? | Được, chỉ với ảnh giả: đọc đúng 11/14 biển thật, 96% ký tự, dù chưa từng thấy ảnh thật nào |
| [5.1](lap05/README.md) | Ghép nhiều model thế nào? | Bám theo từng đối tượng, chỉ chạy model nặng khi cần |
| [5.2](lap05/README.md) | Cảnh đông người có tụt FPS không? | Có. Giới hạn K việc mỗi frame: lần khựng lâu nhất từ 939 còn 329 ms |
| [6.1](lap06/README.md) | Chạy nhiều giờ có tràn bộ nhớ không? | Không, nếu luôn `close()` và `dispose()`. Đã chạy 10 phút, bộ nhớ đi ngang |
| [6.2](lap06/README.md) | Nối vào FLOW thế nào? | Qua một lớp `FlowBridge` chỉ nói chuyện bằng JSON |

**Cách học mỗi lab:** mở trang và bấm chạy trước, đọc phần "Kết quả nói gì" trong README, rồi mới đọc code theo thứ tự gợi ý. Cuối cùng làm phần "Tự kiểm tra", nghĩ xong hãy mở đáp án.

## Toàn cảnh

```
Camera --RTSP--> go2rtc --WebRTC--> <video>                                       Lab 1.1
                                      |  VideoFrame (chuyển sang Worker, không copy)  Lab 1.2
                                      v
  Worker:  chuẩn bị ảnh trên GPU --> model tìm vật thể --> tracker gắn ID         Lab 3.1, 2.1, 5.1
                                                              |  chỉ khi có ID mới, tối đa K việc mỗi frame
                                                              v
                                       model nhận mặt / model đọc biển số         Lab 4.1, 4.2, 5.2
                                                              |
  Trang:   vẽ khung lên video <-------------------------------+--> FlowBridge --JSON--> FLOW   Lab 6.1, 6.2
```

## Từ hay gặp

| Từ | Nghĩa |
| :-- | :-- |
| Frame | Một tấm hình trong video. 30 FPS là 30 tấm mỗi giây, tức mỗi tấm cách nhau 33 ms |
| Main Thread, Worker | Luồng lo giao diện, và luồng phụ chạy nền. Main Thread bận thì trang đơ |
| Tensor | Mảng số nhiều chiều, là input và output của model. `[1, 3, 640, 640]` là 1 ảnh, 3 màu, 640x640 |
| Pre, Infer, Post | Chuẩn bị ảnh, chạy model, dịch kết quả của model thành danh sách khung |
| ONNX | Định dạng file model, để model huấn luyện bằng PyTorch chạy được ở nơi khác |
| WASM, SIMD | Mã máy gần như gốc chạy trên CPU trong trình duyệt. SIMD: một lệnh tính nhiều số cùng lúc |
| WebGPU, shader | Cách trình duyệt dùng GPU để tính toán. Shader là đoạn code chạy trên GPU |
| Readback | Chép dữ liệu từ GPU về RAM. Chậm vì phải chờ GPU làm xong |
| Letterbox | Thu ảnh cho vừa khung vuông, chỗ thừa tô xám, để vật thể không bị méo |
| IoU, NMS | Mức chồng nhau của 2 khung (0 tới 1), và bước bỏ các khung trùng dựa vào đó |
| FP32, FP16, INT8 | Mỗi trọng số của model chiếm 4, 2, 1 byte |
| mAP | Điểm của model nhận diện, từ 0 tới 1. Cao là tìm đủ và ít nhận nhầm |
| Embedding, cosine | Dãy số đại diện cho một khuôn mặt, và mức giống nhau của hai dãy số (1 là giống hệt) |
| Tracker | Gắn cho mỗi vật thể một số ID và giữ nguyên qua các frame |
| Stage 1, Stage 2 | Tìm vật thể trên cả ảnh, rồi soi kỹ từng vật thể |
| Leak | Bộ nhớ dùng xong không trả lại, tích dần tới khi trang sập |

## Kiểm tra

`npm test` chạy các bài test cho phần logic thuần (tracker, bỏ phiếu, mAP, FlowBridge...). Không cần trình duyệt.

Mọi số đo lấy trên Ryzen 5 7530U (GPU tích hợp), Chromium 156 không cửa sổ, ONNX Runtime Web 1.31.1. Máy khác ra số khác, và giữa hai lần chạy cũng lệch nhau vài chục phần trăm.

## Giấy phép của những thứ tải về

| Thứ | Giấy phép | Lưu ý |
| :-- | :-- | :-- |
| YOLO11n (Ultralytics) | AGPL-3.0 | **Dùng trong sản phẩm đóng phải mua giấy phép**, hoặc đổi model khác |
| YuNet, SFace (OpenCV Zoo) | MIT, Apache-2.0 | |
| Model tìm biển số (open-image-models) | MIT | |
| Ảnh phi hành gia (NASA) | Phạm vi công cộng | |
| Ảnh biển số (Wikimedia Commons) | CC BY-SA 4.0 (Lê Huỳnh Bộ), CC BY-SA 3.0 (Tungtm) | Chia sẻ lại phải ghi tên tác giả |
| Font để vẽ biển giả (Google Fonts) | OFL | |

Khuôn mặt và biển số là dữ liệu cá nhân. Các lab chỉ lưu trong trình duyệt của bạn; khi dùng với camera thật, hãy kiểm tra quy định áp dụng cho nơi lắp.
