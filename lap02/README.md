# Lap 02: Chạy model AI trong trình duyệt

## Câu hỏi

- **Lab 2.1:** model AI thật chạy trong trình duyệt nhanh cỡ nào, trên CPU và trên GPU?
- **Lab 2.2:** đã chọn GPU rồi, có phần nào của model vẫn lén chạy trên CPU không?
- **Lab 2.3:** làm sao để F5 không phải tải lại cả model?

**Trả lời ngắn:** GPU nhanh nhất (69 ms mỗi ảnh, so với 105 ms của CPU 4 thread), kể cả GPU tích hợp. Bước NMS không chạy được trên GPU nên ta viết nó bằng JS. Còn model thì lưu vào OPFS, một ổ đĩa riêng của trang web.

Model là **YOLO11n thật**, nhận diện 80 loại vật thể, có người và xe.

## Chạy

Đứng ở thư mục gốc của dự án:

```bash
scripts/setup.sh       # 1 lần
npm start              # Ctrl+C để tắt
scripts/chrome.sh      # terminal khác: mở Chromium có bật WebGPU
```

Trang chủ <http://127.0.0.1:8020/> cho biết trình duyệt có WebGPU và WASM nhiều thread hay không. Mở bằng trình duyệt khác vẫn được, nhưng có thể thiếu WebGPU.

Muốn nhận diện trên RTSP: chạy thêm `lap01/scripts/run.sh`, rồi dán link ở Lab 2.1. Camera giả mặc định chỉ có hình test nên không nhận ra gì; dùng `lap01/scripts/run.sh models/sample.mp4` để có người và xe.

## Nên đọc theo thứ tự

| # | File | Đọc để hiểu |
| :-- | :-- | :-- |
| 1 | `export.py` | PyTorch sang ONNX, shape cố định |
| 2 | `shared/yolo.js` | Pre (letterbox, CHW) và Post (giải mã, NMS) |
| 3 | `shared/detector.worker.js` | Tạo session, chạy model, giải phóng tensor |
| 4 | `shared/detector.js` | Gọi Worker như gọi hàm async |
| 5 | `lab2.1/main.js` | Benchmark và nhận diện trực tiếp |
| 6 | `lab2.2/main.js` | Đọc kết quả profiler |
| 7 | `shared/model-store.js` | Lưu file vào OPFS |
| 8 | `../server.mjs` | Vì sao cần COOP/COEP |

```
Main Thread: <video> -> VideoFrame --transfer--> Worker: pre -> ONNX Runtime -> post -> close()
             vẽ khung <----------- danh sách box ----------'
```

Các số đo dưới đây lấy trên máy này: Ryzen 5 7530U (GPU tích hợp), Chromium 156 headless, ONNX Runtime Web 1.31.1. Giữa các lần chạy, số có thể lệch vài chục phần trăm.

---

## Lab 2.1: Benchmark

| Cấu hình | Cold start | Pre | Infer | Post | FPS tối đa |
| :-- | --: | --: | --: | --: | --: |
| WASM 1 thread | 1249 ms | 5,2 | 294,6 | 0,7 | 3,3 |
| WASM 4 thread | 1199 ms | 6,4 | 105,3 | 0,9 | 8,9 |
| WebGPU | 673 ms | 6,2 | 68,7 | 0,9 | 13,2 |

- **Infer chiếm gần hết thời gian**, nên hiện tại tối ưu Pre hay Post chưa có ý nghĩa nhiều.
- 4 thread nhanh hơn 1 thread khoảng 2,8 lần, không phải 4 lần.
- GPU ở đây là loại tích hợp nên chỉ hơn WASM 4 thread khoảng 1,5 lần. Card rời thường chênh nhiều hơn.
- **Cold start** gồm khởi động runtime, tối ưu graph, và lần chạy đầu (WebGPU còn phải biên dịch shader). Trên sản phẩm thật nên chạy nháp trước khi cho người dùng thấy.

Nhận diện trực tiếp (WebGPU): video vẫn 30 FPS, AI khoảng 14 FPS, với cả file mẫu lẫn RTSP.

Vì sao có header COOP/COEP: WASM nhiều thread cần `SharedArrayBuffer`, và trình duyệt chỉ cho dùng khi trang có 2 header này.

---

## Lab 2.2: Node rơi về CPU

Yêu cầu WebGPU không có nghĩa là mọi node đều chạy trên GPU. Node nào WebGPU không hỗ trợ, hoặc ORT thấy để ở CPU hợp hơn, sẽ chạy trên CPU.

| Model | Node GPU | Node CPU | Copy GPU/CPU |
| :-- | --: | --: | --: |
| NMS bằng JS | 191 | **0** | 0 |
| NMS trong graph | 214 | **27** | 8 |

`NonZero` và `NonMaxSuppression` có số lượng kết quả thay đổi theo nội dung ảnh, nên rơi về CPU và kéo theo các node nhỏ phía sau.

| Cấu hình | Infer | Post | Tổng |
| :-- | --: | --: | --: |
| WebGPU, NMS bằng JS | 56,4 | 0,9 | 57,3 ms |
| WebGPU, NMS trong graph | 54,8 | 0,0 | 54,8 ms |
| WASM, NMS bằng JS | 145,9 | 1,5 | 147,4 ms |
| WASM, NMS trong graph | 124,5 | 0,0 | 124,5 ms |

**Trái với dự đoán, ở đây rơi về CPU không làm chậm rõ rệt.** Các node đó nằm ở cuối graph, lúc dữ liệu đã ít, và đằng nào cũng phải đưa kết quả về CPU một lần. Chênh lệch trên cũng nằm trong mức dao động giữa các lần chạy, nên đừng kết luận cách nào nhanh hơn. Rơi về CPU đáng lo khi nó nằm **giữa** graph, làm dữ liệu lớn phải qua lại nhiều lần. Lab 4.1 có đúng một ca như vậy, chậm hơn 20 lần.

Vẫn nên chọn NMS bằng JS: đổi được ngưỡng mà không phải export lại, và 100% node nằm trên GPU, là điều kiện cho Lab 3.1.

Lưu ý khi đọc profiler: với node GPU, thời gian ghi được là lúc CPU **ra lệnh**, không phải lúc GPU làm việc. Vì vậy trang chỉ hiện thời gian của node CPU.

---

## Lab 2.3: Lưu model cục bộ

| File | MB | Lần đầu | Sau F5 |
| :-- | --: | :-- | :-- |
| `yolo11n.onnx` | 10,7 | mạng, 105 ms | OPFS, 28 ms |
| Runtime `.wasm` | 28,7 | mạng, 168 ms | OPFS, 45 ms |

Ở đây "mạng" là chính máy này. Với đường truyền 20 Mbps thì 39 MB mất khoảng 16 giây, nên lợi ích thật lớn hơn nhiều.

- **Runtime nặng hơn cả model.** Chỉ lưu model thì F5 vẫn phải tải thêm gần 29 MB.
- Tự kiểm tra: `F12` > **Network**, F5, lọc `onnx` hoặc `wasm`. Lần hai không còn hai file này (file `.mjs` nhỏ vẫn tải). Server đã cấm HTTP cache nên chắc chắn là nhờ OPFS.
- Đổi model thì phải tăng `VERSION` trong `model-store.js`, nếu không người dùng kẹt với bản cũ.
- Lab 2.1 và 2.2 cố ý không dùng OPFS, để code của mỗi lab chỉ nói về một chuyện.

---

## Tự kiểm tra

1. Xóa 2 dòng header COOP/COEP trong `server.mjs`. Dòng "WASM 4 thread" thay đổi thế nào?
2. Đổi `THREADS` thành 12. Có nhanh gấp 3 lần 4 thread không?
3. Sửa `imgsz=640` thành 320 rồi export lại (nhớ sửa `SIZE` và số 8400 thành 2100 trong `yolo.js`). Infer giảm mấy lần? Vật thể nhỏ còn nhận ra không?
4. Hạ `CONF` xuống 0.05. Kết quả thay đổi thế nào? Post có chậm đi không?

<details><summary>Đáp án</summary>

1. Tụt từ 135 xuống 316 ms, bằng đúng bản 1 thread. Đáng nói là ONNX Runtime **không báo lỗi gì**, chỉ lặng lẽ chạy 1 thread. Vì vậy trang có in dòng cảnh báo riêng.
2. Không, còn **chậm hơn**: 210 ms so với 135 ms của 4 thread. Máy này có 6 nhân thật, 12 là số luồng. Các luồng phải chờ nhau và giành CPU với chính trình duyệt.
3. Ảnh nhỏ đi 4 lần về diện tích. WASM 1 thread nhanh hơn 3,5 lần (316 xuống 90 ms), WebGPU chỉ 2,2 lần (102 xuống 45 ms) vì mỗi lần gọi GPU luôn tốn một khoản cố định. Trên ảnh mẫu vẫn tìm đủ 5 vật thể, nhưng đó đều là vật to. Người ở xa chỉ còn vài pixel thì sẽ mất; hãy thử với video của bạn.
4. Tìm ra 8 vật thể thay vì 5, nhưng 3 cái thêm vào là những cái model kém tự tin, nên dễ là nhầm. Hãy nhìn hình để tự chấm. Post **không** chậm đi (khoảng 1,2 ms cả hai lần), vì nó luôn phải duyệt hết 8400 ô dù ngưỡng là bao nhiêu.

Các số trong phần này đo cùng một buổi, lúc máy còn chạy chương trình khác, nên cao hơn bảng ở Lab 2.1. Chỉ dùng để so với nhau.
</details>

Giấy phép: YOLO11 của Ultralytics theo AGPL-3.0. Nếu FLOW là sản phẩm thương mại đóng, cần mua giấy phép hoặc chọn model khác.
