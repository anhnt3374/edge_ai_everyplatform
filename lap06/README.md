# Lap 06: Chạy bền nhiều giờ, và nối vào FLOW

## Câu hỏi

- **Lab 6.1:** màn hình giám sát mở cả ngày. Bộ nhớ có tràn không? Camera rớt mạng hay GPU bị ngắt thì có tự sống lại không?
- **Lab 6.2:** làm sao để FLOW dùng được kết quả mà không phải biết gì về AI?

## Lab 6.1: 4 camera, chạy lâu

<http://127.0.0.1:8020/lap06/lab6.1/>. Bấm **Bắt đầu**. Mở phần "Dùng camera RTSP thật" nếu muốn thay video mẫu.

```
Camera 1 --\
Camera 2 ---\   chia lượt     MỘT Worker, MỘT model
Camera 3 ---/  (round-robin)  nhưng 4 tracker riêng
Camera 4 --/
```

**Vì sao chỉ một model?** Máy chỉ có một GPU. Nạp 4 bản model tốn gấp 4 bộ nhớ mà không nhanh hơn. Tracker thì phải riêng, vì người số 3 ở camera 1 không liên quan gì tới camera 2.

### Kết quả nói gì

Chạy liên tục 10 phút, khoảng 8.580 frame, 4 video mẫu (bản FP32):

| | Sau 30 giây | Sau 5 phút | Sau 10 phút |
| :-- | --: | --: | --: |
| RAM của trang | 73 MB | 73 MB | 73 MB |
| Tiến trình GPU của Chromium | 245 MB | 245 MB | 248 MB |
| Bộ nhớ GPU cả máy | 1424 MB | 1442 MB | 1444 MB |
| Frame và tensor đang mở | 0 / 0 | 0 / 0 | 0 / 0 |

1. **Bộ nhớ đi ngang.** Nếu mỗi frame quên một tensor (khoảng 4 MB) thì sau 8.580 frame đã mất hơn 30 GB.
2. **FP16 đáng dùng thật.** Đổi YOLO11n sang bản FP16 của Lab 4.1, tổng tốc độ từ khoảng 14 lên **20 FPS, tức 5 FPS mỗi camera**. Lab này hiện dùng FP16, và tự quay về FP32 nếu GPU không hỗ trợ. Bản FP16 đã chạy lại 2,5 phút, bộ nhớ cũng đi ngang.
3. **5 FPS là mức thấp nhất mà lộ trình mong muốn (5 tới 10)**, trên GPU tích hợp. Muốn hơn thì export model 320x320 (Lab 2.1, câu 3: nhanh hơn khoảng 2 lần) hoặc dùng card rời.

Lộ trình đề nghị theo dõi 30 phút. Mới chạy 10 phút, nên **phần 30 phút với camera thật là của bạn**: mở Chrome Task Manager và nhìn cột GPU memory.

### Hai kiểu leak

JavaScript tự dọn bộ nhớ của JavaScript. Nhưng `VideoFrame` và tensor GPU nằm **ngoài** tầm nhìn của nó: với bộ dọn rác, đó chỉ là vật nhỏ vài chục byte, không đáng dọn gấp, dù phía sau là vài MB.

| Quên gì | Nhìn thấy gì |
| :-- | :-- |
| `frame.close()` | Số "VideoFrame đang mở" tăng mãi (256 sau 45 giây). Console của Chrome cảnh báo *"A VideoFrame was garbage collected without being closed"*. Trên máy này bộ nhớ **không** tăng rõ, vì Chrome dọn hộ, nhưng muộn. Đừng dựa vào đó: chính cảnh báo ấy nói video có thể bị khựng |
| `tensor.dispose()` | Bộ nhớ GPU của máy từ 1529 lên 2661 MB sau 48 giây, khoảng 4 MB cho mỗi frame. **Đường RAM trên trang vẫn đứng yên ở 73 MB** |

Dòng thứ hai là kiểu leak nguy hiểm nhất: nhìn biểu đồ RAM thì mọi thứ hoàn hảo, còn máy thì đang đi tới chỗ sập. Muốn thấy phải mở Chrome Task Manager (`Shift+Esc`), cột "GPU memory".

### Tự hồi phục

| Sự cố | Cách phát hiện | Cách xử lý | File |
| :-- | :-- | :-- | :-- |
| Camera mất hình | Quá 5 giây không có frame mới | Đóng, chờ 1, 2, 4... tối đa 15 giây rồi nối lại | `shared/camera.js` |
| Mất GPU | `device.lost` | Bỏ cả Worker, tạo cái mới | `shared/engine.js` |
| Màn hình tự tắt | | Wake Lock, xin lại mỗi khi quay về tab | `lab6.1/main.js` |

Đo thử: bấm "Giả lập mất GPU" thì trong vòng 8 giây model đã chạy lại; "Giả lập camera 1 mất hình" thì trong vòng 10 giây camera có hình lại, và 3 camera kia không bị ảnh hưởng.

**Bài học:** không tin trạng thái kết nối. Camera mất điện mà go2rtc còn sống thì WebRTC vẫn báo "connected". Dấu hiệu duy nhất đáng tin là có frame mới hay không.

**Chạy như một ứng dụng:** nhờ `manifest.webmanifest`, trong menu Chrome có mục cài đặt trang thành ứng dụng, mở ra toàn màn hình, không có thanh địa chỉ.

## Lab 6.2: FlowBridge

<http://127.0.0.1:8020/lap06/lab6.2/>. Bên trái bấm **Chạy**, bên phải là trang đóng vai FLOW.

```
Pipeline (Lap 05) --publish()--> FlowBridge --JSON--> postMessage  (AI nằm trong iframe của FLOW)
                                                  \-> HTTP         (gửi về server)
```

Một bản tin:

```json
{
  "schema": "edge-ai.observation/1",
  "camera_id": "cam-01", "sequence": 18, "timestamp": "2026-12-23T12:08:38.708Z",
  "frame_size": [1280, 720],
  "tracks": [
    { "id": "12", "class": "person", "box": [513, 650.4, 596.9, 720], "score": 0.906,
      "identity": { "name": "Buzz Aldrin", "similarity": 0.8 } },
    { "id": "13", "class": "car", "box": [40, 60, 380, 300], "score": 0.91,
      "plate": { "text": "18A41083", "reads": 4 } }
  ],
  "metrics": { "process_ms": 41.2, "fps": 20, "waiting": 0 }
}
```

**Vì sao cần một lớp riêng?** Trang FLOW bên phải tự đếm số người qua vạch mà không có dòng code AI nào. Mai này đổi YOLO sang model khác, FLOW không phải sửa gì. Ngược lại FLOW đổi giao diện cũng không đụng tới AI.

Ba quyết định trong `shared/flow-bridge.js`:

- **Gửi thưa:** 5 bản tin mỗi giây, không phải mọi frame.
- **Không bắt AI chờ mạng:** `publish()` trả về ngay. Mất mạng thì giữ lại tối đa 300 bản tin rồi gửi bù, đầy thì bỏ cái cũ nhất. Không có trần này thì mất mạng một đêm là tràn bộ nhớ.
- **Đánh số `sequence`:** bên nhận nhìn là biết có mất bản tin hay không.

### Nối vào FLOW thật

Bản tin HTTP được ghi thành file mà `flow-sim` đọc được:

```bash
node lap06/flow-receiver.mjs      # server nhận giả, ghi vào lap06/out/<camera_id>.jsonl
```

Rồi tích ô "Gửi thêm qua HTTP" trong trang. Đã kiểm tra: `flow-sim/prepare/adapters/jsonl.py` đọc được file này. **Chưa làm:** nối trực tiếp vào giao diện FLOW. Trang đó đang lấy dữ liệu qua API `ListObservations` với các trường khác (`track_id`, `class_id`, `bbox_px`...), nên cần thêm một hàm đổi định dạng ở phía server, giống `toFlowSim` trong `flow-receiver.mjs`.

## Đọc code theo thứ tự

| # | File | Đọc để hiểu |
| :-- | :-- | :-- |
| 1 | `shared/round-robin.js` | Chia lượt công bằng |
| 2 | `lab6.1/worker.js` | Chỗ mở, đóng, và cố tình quên đóng tài nguyên |
| 3 | `shared/camera.js` | Canh chừng và nối lại |
| 4 | `shared/engine.js` | Dựng lại Worker khi mất GPU |
| 5 | `lab6.1/main.js` | Vòng điều phối `dispatch` |
| 6 | `shared/flow-bridge.js` | Định dạng bản tin, hàng đợi, gửi lại |
| 7 | `lab6.2/main.js` | FLOW chỉ dùng JSON |
| 8 | `flow-receiver.mjs` | Nhận HTTP, kiểm tra đầu vào, đổi định dạng |

## Tự kiểm tra

1. Vì sao `RoundRobin` bắt đầu từ camera **sau** camera vừa chạy, thay vì luôn từ camera 1?
2. Vì sao chờ 1, 2, 4, 8 giây mà không thử nối lại mỗi 100 ms cho nhanh?
3. FLOW nhận được `sequence` 10, 11, 14. Chuyện gì đã xảy ra?
4. Trong `lab6.2/main.js`, bỏ dòng kiểm tra `origin` thì nguy hiểm gì?
5. AI chạy 20 FPS nhưng chỉ gửi 5 bản tin mỗi giây. Bộ đếm qua vạch của FLOW có thể sai trong trường hợp nào?

<details><summary>Đáp án</summary>

1. Khi máy quá tải, luôn bắt đầu từ camera 1 thì camera 1 và 2 chiếm hết lượt, camera 4 không bao giờ được xử lý.
2. Server đang khởi động lại mà hàng chục màn hình dồn dập gọi vào thì nó càng khó dậy. Chờ tăng dần cho nó thời gian, và có trần 15 giây để không chờ quá lâu.
3. Mất 2 bản tin (12 và 13). Nhiều khả năng hàng đợi đã đầy trong lúc mất mạng nên bỏ bớt cái cũ.
4. Trang nào mở được FLOW trong iframe hay cửa sổ con cũng gửi message vào được. Kẻ xấu có thể gửi biển số hoặc danh tính giả.
5. Vật đi ngang qua khung hình quá nhanh, chỉ xuất hiện trong một bản tin rồi biến mất, hoặc đổi ID đúng lúc qua vạch. Cần chính xác thì đếm ngay phía AI ở mọi frame rồi gửi con số.
</details>
