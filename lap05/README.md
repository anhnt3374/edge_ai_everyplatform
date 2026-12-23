# Lap 05: Ghép nhiều model, và giữ FPS khi cảnh đông

## Câu hỏi

- **Lab 5.1:** biết "có một khuôn mặt" chưa đủ, phải biết **là ai**. Biết "có một chiếc xe" chưa đủ, phải biết **biển số gì**. Việc đó cần nhiều model nối nhau. Làm sao để không chậm đi mấy lần?
- **Lab 5.2:** khi có 15 người cùng lúc thì sao?

## Chạy

`npm start`, rồi mở:

- <http://127.0.0.1:8020/lap05/lab5.1/>: bấm **Nạp 3 người mẫu**, rồi **Chạy video mẫu**. Đổi ô đầu tiên để xem nhánh biển số. Chọn được file video của bạn, hoặc dán RTSP.
- <http://127.0.0.1:8020/lap05/lab5.2/>: bấm **Chạy thí nghiệm**, chờ khoảng 1 phút.

## Lab 5.1: Ghép thành chuỗi

```
Nhánh A:  tìm mặt (YuNet) -> tracker -> [người mới?] -> căn thẳng 112x112 -> vector 128 số (SFace) -> so với người quen
Nhánh B:  tìm xe (YOLO11n) -> tracker -> [chưa chốt biển?] -> tìm biển trong vùng xe -> đọc chữ (Lab 4.2) -> bỏ phiếu
          '------------ Stage 1: mỗi 2 frame -----------'   '------------- Stage 2: chỉ khi cần -------------'
```

**Ý chính: tracker là thứ giúp tiết kiệm.** Model tìm mặt không có trí nhớ, frame nào cũng như gặp lần đầu. Tracker gắn cho mỗi khuôn mặt một số ID, nên mỗi người chỉ cần nhận dạng một lần thay vì 30 lần mỗi giây. Hãy nhìn dòng "Stage 2 chạy ... lần": nó về 0 ngay khi mọi người đã có tên.

**Kết quả trên ảnh phi hành đoàn Apollo 11:** nhận đúng cả 3 người từ một ảnh chân dung khác. Độ giống 0,76 / 0,80 / 0,87, trong khi cặp sai cao nhất chỉ 0,36. Ngưỡng 0,4 nằm giữa hai nhóm này. Thêm 100 người giả vào danh sách, kết quả không đổi. Đây chỉ là 3 người, ảnh rõ: dùng thật thì phải chọn lại ngưỡng trên khuôn mặt của chính camera đó.

**Kết quả nhánh biển số:** ở chế độ camera cổng, video mẫu có 14 biển, chốt đúng **12/14**. Đáng chú ý là `18A41083` và `99C12188`: đọc trên một tấm ảnh thì model sai cả hai, nhưng bỏ phiếu qua nhiều frame lại ra đúng.

Chế độ đường phố thì **chưa dùng được với camera nhìn từ xa**. Thử trên một video giao lộ 1024x850, biển chỉ rộng 15 tới 60 px và rõ trong chốc lát: tìm xe và bám theo tốt, nhưng hầu hết biển không đủ 3 lần đọc hợp lệ nên không chốt, và biển duy nhất chốt được nhiều khả năng là sai. Bảng "biển rộng bao nhiêu pixel" ở [Lab 4.2](../lap04/README.md) cho biết vì sao. Cách chữa là camera nét hơn hoặc đặt gần hơn, không phải sửa code.

Hai chế độ của nhánh B:

- **Camera đường phố:** tìm xe trước, rồi phóng to vùng xe để tìm biển. Biển rộng vài chục pixel thì tìm trên cả khung hình sẽ sót.
- **Camera cổng:** biển đã to sẵn, tìm thẳng. YOLO gần như không nhận ra "xe" khi khung hình chỉ có mỗi cái đuôi xe.

### Một lỗi thật đã gặp khi làm lab này

Lúc máy bận, khung trên video cứ chớp tắt, dù kết quả gửi đi vẫn đủ. Nguyên nhân: tracker ẩn mọi vật "chưa thấy trong 0,3 giây". Máy nhanh thì đúng, nhưng máy chậm thì hai lần tìm đã cách nhau 0,5 giây, nên vật nào cũng bị coi là mất dấu. Cách sửa nằm trong hàm `active()` của `tracker.js`. Bài học: **mọi hằng số thời gian đều ngầm giả định máy chạy nhanh cỡ nào**, nên phải thử cả lúc máy đang nặng tải.

### Bốn ý tưởng đáng nhớ

1. **Tracker** (`tracker.js`) đoán vật thể sẽ ở đâu bằng Kalman filter, rồi ghép với khung mới chồng lên nhiều nhất. Nhờ đoán được, ta chỉ cần chạy model tìm kiếm mỗi 2 frame.
2. **Căn thẳng khuôn mặt** (`align.js`): xoay và phóng để mắt, mũi, miệng về đúng vị trí mà model đã quen lúc học.
3. **Vector thay cho ảnh** (`gallery.js`): mỗi người là 128 số, so hai người chỉ là một phép nhân cộng. Lưu trong IndexedDB, không gửi đi đâu.
4. **Bỏ phiếu** (`vote.js`): một frame dễ đọc sai một ký tự, nhưng ít khi sai cùng một chỗ ở nhiều frame. Lưu ý giới hạn: nếu model **luôn** nhầm một kiểu thì bỏ phiếu bao nhiêu lần cũng vô ích.

## Lab 5.2: Cảnh đông

| Cảnh | Giới hạn | Số mặt | FPS | Frame thường | Frame chậm nhất | Chờ có tên |
| :-- | :-- | --: | --: | --: | --: | --: |
| 1 người | không | 1,0 | 27,5 | 41 ms | 217 ms | 117 ms |
| 1 người | K = 2 | 1,0 | 27,5 | 42 ms | 223 ms | 117 ms |
| Đông | không | 15,2 | 16,8 | 41 ms | **939 ms** | 86 ms |
| Đông | K = 2 | 16,8 | 20,2 | 40 ms | **329 ms** | **401 ms** |

- **Đông người không làm frame nào cũng chậm.** Frame thường vẫn khoảng 40 ms. Chỉ những frame có nhiều người mới xuất hiện mới khựng, và trung bình che mất điều đó. Vì vậy phải nhìn "Frame chậm nhất".
- **Giới hạn K không làm việc ít đi, mà trải đều ra.** Lần khựng lâu nhất từ 939 còn 329 ms. Cái giá: mỗi người chờ có tên lâu hơn, 401 thay vì 86 ms. Với giám sát, đổi như vậy là đáng.
- Cảnh 1 người cũng có một frame hơn 200 ms: đó là lần chạy SFace đầu tiên, GPU phải biên dịch shader. Sản phẩm thật nên chạy nháp trước.
- **Ai được làm trước?** (`budget.js`) Người chưa có tên trước, rồi tới khuôn mặt to và rõ.

## Đọc code theo thứ tự

| # | File | Đọc để hiểu |
| :-- | :-- | :-- |
| 1 | `shared/tracker.js` | Dự đoán rồi ghép |
| 2 | `shared/face-pipeline.js` | Cả nhánh A nằm trong hàm `process` |
| 3 | `shared/align.js`, `shared/gallery.js` | Căn thẳng, so vector |
| 4 | `shared/plate-pipeline.js`, `shared/vote.js` | Nhánh B và bỏ phiếu |
| 5 | `shared/budget.js` | Một dòng code, nhưng là cả Lab 5.2 |
| 6 | `shared/session.js` | Mở và dọn dẹp một phiên chạy |
| 7 | `test/shared.test.mjs` | Ví dụ nhỏ cho từng ý ở trên |

## Tự kiểm tra

1. Đặt `detectEvery: 6` trong `face-pipeline.js`. Được gì, mất gì?
2. Đặt ngưỡng giống nhau là 0,2 thay vì 0,4. Điều gì xảy ra? Với cửa ra vào tự động thì nguy hiểm ở đâu?
3. Đặt K = 1 trong Lab 5.2. Cột nào tốt lên, cột nào xấu đi?
4. Hai người đi ngang qua nhau, che khuất nhau 2 giây. ID có giữ nguyên không?
5. Vì sao tracker nhận thời gian thật (giây) chứ không đếm frame?

<details><summary>Đáp án</summary>

1. Nhẹ máy hơn, nhưng Kalman phải tự đoán lâu hơn. Vật đi thẳng đều thì không sao, vật đổi hướng thì khung lệch khỏi mặt và dễ mất ID. Người mới cũng được phát hiện trễ hơn.
2. Cặp sai cao nhất đo được là 0,36, tức vượt ngưỡng 0,2: người lạ sẽ bị gán tên người quen. Cửa tự động sẽ mở cho người lạ. Nhầm kiểu này thường tệ hơn nhiều so với không nhận ra người quen, nên phải chọn ngưỡng theo hậu quả.
3. "Frame chậm nhất" giảm, "Chờ có tên" tăng. K quá nhỏ mà người mới tới liên tục thì hàng chờ không bao giờ vơi.
4. Không. `maxLost` là 1 giây, quá thời gian đó track bị xóa và người đó nhận ID mới. Nhưng ở nhánh A, tên vẫn đúng, vì ID mới được nhận dạng lại từ đầu.
5. Trong trình duyệt, số frame bị bỏ thay đổi liên tục theo tải máy. Đếm frame thì cùng một tốc độ đi bộ sẽ lúc nhanh lúc chậm trong mắt Kalman.
</details>
