# Lap 01: Trình duyệt và luồng video

Gồm Lab 1.1 và Lab 1.2 trong `ROADMAP.md`. JavaScript thuần, không framework, không bước build.

## Chạy

```bash
./scripts/setup.sh     # 1 lần: tải go2rtc, hls.js, tạo video mẫu
./scripts/run.sh       # chạy go2rtc + camera giả, Ctrl+C để tắt
```

Mở <http://127.0.0.1:1984/> bằng **Chrome/Chromium**. Nếu máy chỉ có Chromium của Playwright:

```bash
~/.cache/ms-playwright/chromium-*/chrome-linux64/chrome http://127.0.0.1:1984/
```

Dùng video của bạn làm camera giả: `./scripts/run.sh duong_dan/video.mp4`.
Dùng camera thật: dán link `rtsp://...` vào ô nhập trên trang (có ở cả hai lab). Khi đó không đo được độ trễ, chỉ xem FPS.
Muốn biết camera phát bao nhiêu FPS để so: `ffprobe -v error -select_streams v -show_entries stream=codec_name,avg_frame_rate "rtsp://..."`.
Nên để camera ở H.264; H.265 qua WebRTC tùy trình duyệt và phần cứng.

## Nên đọc theo thứ tự

| # | File | Đọc để hiểu |
| :-- | :-- | :-- |
| 1 | `go2rtc.yaml` | Camera đi vào đâu, ra bằng cổng nào |
| 2 | `scripts/fake-camera.sh` | Biến video thành RTSP, đóng mã thời gian lên hình |
| 3 | `lab1.1/webrtc.js` | Bắt tay WHEP: offer, answer, ICE |
| 4 | `lab1.1/mse.js` | Tự nạp buffer và tự đuổi theo live |
| 5 | `lab1.1/hls.js` | Playlist + segment |
| 6 | `lab1.1/latency.js` | Cách đo độ trễ |
| 7 | `lab1.2/work.js` | Phần xử lý nặng, dùng chung cho 2 chế độ |
| 8 | `lab1.2/main.js` | Lấy frame, bỏ frame, chuyển sang Worker |
| 9 | `lab1.2/worker.js` | Nhận frame, vẽ, `close()` |
| 10 | `lab1.2/bench.js` | Copy và transfer tốn bao nhiêu |

---

## Lab 1.1: Cầu nối RTSP

Trình duyệt không đọc được RTSP, nên cần go2rtc đứng giữa. go2rtc chỉ **đóng gói lại** H.264, không nén lại, nên tốn rất ít CPU.

```
FFmpeg --đẩy RTSP--> go2rtc [cam_fake] --kéo RTSP--> go2rtc [cam] --+-- WebRTC (UDP) ------------+
                                                                    +-- MSE (fMP4 / WebSocket) --+--> <video>
                                                                    +-- HLS (segment / HTTP) ----+
```

| | WebRTC | MSE | HLS |
| :-- | :-- | :-- | :-- |
| Đường truyền | thường là UDP | WebSocket (TCP) | HTTP (TCP) |
| Đơn vị gửi | gói RTP | mẩu fMP4 nhỏ | cả segment |
| Mạng mất gói | có thể bỏ frame, giữ độ trễ thấp | chờ gửi lại, trễ dồn lên | chờ gửi lại, trễ dồn lên |
| Bám live | trình duyệt tự lo | tự viết (`chaseLiveEdge`) | hls.js lo |
| Hợp với | giám sát trực tiếp | mạng chặn UDP | nhiều người xem, xem lại |

**Làm thử:** bấm **Bắt đầu**, chờ khoảng 5 giây, bấm **Đo lại từ đầu** rồi đọc cột Trung vị.

Số đo thử trên máy này (Ryzen 5 7530U, Chromium 156 headless, mọi thứ cùng một máy):

| | Trung vị | p95 |
| :-- | --: | --: |
| WebRTC | 29 ms | 31 ms |
| MSE | 53 ms | 54 ms |
| HLS | 558 ms | 559 ms |

Đừng coi đây là số thực tế ngoài hiện trường: ở đây không có mạng thật, không có độ trễ của cảm biến và encoder trong camera, và HLS đã được chỉnh để trễ thấp. Mỗi lần chạy cũng lệch nhau (một lần khác MSE là 62 ms, HLS là 661 ms). Thứ tự WebRTC < MSE < HLS mới là điều cần nhớ.

**Lỗi hay gặp:** WebRTC kẹt ở "connecting". Thường do cổng media chỉ nghe trên `127.0.0.1` (Chrome không dùng loopback cho ICE), hoặc tường lửa chặn cổng 18555.

---

## Lab 1.2: Main Thread, Worker và zero-copy

Main Thread phải lo cả JS, layout, chuột và bàn phím. Màn hình 60 Hz chỉ cho 16,7 ms mỗi khung, nên một tác vụ 40 ms là đủ làm UI giật.

```
Chế độ 1:  video -> drawImage -> getImageData -> xử lý 40 ms          (tất cả trên Main Thread)
Chế độ 2:  video -> new VideoFrame -> postMessage(transfer) | Worker: vẽ + xử lý 40 ms -> close()
```

Cả hai chế độ gọi **cùng một hàm** `processFrame`, kể cả `getImageData`. Biến duy nhất thay đổi là thread chạy nó.

**Làm thử:** chuyển qua lại 3 chế độ, nhìn quả bóng và gõ vào ô chữ. Số đo thử trên cùng máy:

| | FPS xử lý | Frame bỏ/s | UI FPS | Khựng lâu nhất |
| :-- | --: | --: | --: | --: |
| Tắt xử lý | - | 0 | 60 | 17 ms |
| 1. Main Thread | 21 | 9 | **21** | **50 ms** |
| 2. Worker | 20 | 10 | **60** | **17 ms** |

**Worker không làm xử lý nhanh hơn.** Cả hai đều khoảng 20 FPS, vì mỗi frame tốn khoảng 47 ms trong khi frame mới tới mỗi 33 ms. Worker chỉ giữ cho UI mượt. Muốn đủ 30 FPS thì phải giảm thời gian xử lý, đó là việc của các giai đoạn sau.

### Zero-copy

Nút **Đo copy và transfer** gửi 1 frame 1080p RGBA (8,3 MB) sang Worker:

| | Main Thread bị chặn |
| :-- | --: |
| `ArrayBuffer`, copy | 6,0 ms |
| `ArrayBuffer`, transfer | < 0,1 ms |
| `VideoFrame`, transfer | < 0,1 ms |

Transfer chỉ chuyển quyền sở hữu, nên bên gửi không dùng lại được nữa. "Zero-copy" ở đây là **bước chuyển thread**. Lệnh `getImageData` trong Worker vẫn copy pixel; Lab 3.1 mới bỏ nốt bước này.

### Đọc HUD

- **Decode**: lấy từ `processingDuration`, tính từ lúc nộp gói cho decoder tới lúc có hình, gồm cả thời gian nằm trong hàng đợi. Vì vậy 100 ms không có nghĩa là mỗi frame tốn 100 ms CPU.
- **JS heap**: chỉ là bộ nhớ JS, **không gồm** `VideoFrame` hay bộ nhớ GPU. Săn leak phải xem Chrome Task Manager (`Shift+Esc`).

### Ghi trace trong DevTools

1. Mở `F12`, tab **Performance**, chọn chế độ 1, ghi khoảng 3 giây rồi dừng.
2. Hàng **Main**: các khối dài có góc đỏ (Long task). Hàng **Timings**: các thanh `pre`, `infer`, `post`.
3. Ghi lại với chế độ 2: hàng Main gần như trống, các khối đó chuyển sang hàng **Worker**.

---

## Tự kiểm tra

1. Trong `lab1.2/main.js`, nếu bỏ `pending` và gửi mọi frame cho Worker thì độ trễ và RAM ra sao? Vì sao?
2. Tạm bỏ `frame.close()` trong `lab1.2/worker.js`. Chuyện gì xảy ra, sau bao lâu?
3. Đặt xử lý giả lập còn 10 ms. Chế độ 1 đã đủ mượt chưa? Vậy khi nào mới cần Worker?
4. Đổi `-g 30` thành `-g 150` trong `fake-camera.sh`. Độ trễ HLS và thời gian hiện hình đầu tiên thay đổi thế nào?
