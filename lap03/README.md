# Lap 03: Chuẩn bị ảnh cho model nhanh hơn

## Câu hỏi

Model YOLO cần ảnh ở một dạng rất riêng: vuông 640x640, tách rời 3 màu, giá trị từ 0 tới 1. Video thì có dạng khác. Bước đổi từ dạng này sang dạng kia gọi là **Pre**. Lab 3.1 cho 3 cách làm cùng một việc đua với nhau.

## Chạy

`npm start`, mở <http://127.0.0.1:8020/lap03/lab3.1/>, bấm **Bắt đầu đua**.

## Kết quả nói gì

| Cách | Pre riêng | Trọn gói | Giảm | Lệch pixel | Vật thể |
| :-- | --: | --: | --: | --: | --: |
| 1. Canvas + vòng lặp JS | 17,8 ms | 86,6 ms | | 0 | 5 |
| 2. C++ / WASM SIMD | 4,6 ms | 69,9 ms | 19% | 0,24 | 5 |
| 3. WebGPU compute shader | 2,8 ms | 59,9 ms | 31% | 0,13 | 5 |

1. **Nhìn cột "Trọn gói", đừng chỉ nhìn "Pre riêng".** Pre nhanh gấp 6 lần, nhưng người dùng chỉ thấy nhanh hơn 31%, vì phần lớn thời gian vẫn là chạy model.
2. **Cách 3 lợi hơn con số Pre cho thấy.** Pre bớt 15 ms mà trọn gói bớt gần 27 ms. Nhiều khả năng phần còn lại là vì ảnh đã ở sẵn trên GPU, không phải chép 4,9 MB từ RAM lên nữa.
3. **Kết quả không đổi.** Pixel lệch chưa tới 0,3 trên thang 255 (do mỗi cách nội suy hơi khác nhau) và cả ba vẫn tìm ra 5 vật thể. Tối ưu mà không kiểm tra điều này thì không biết mình có làm hỏng model hay không.

Vì sao cách 1 ở đây tốn 17,8 ms, còn cột Pre của Lab 2.1 chỉ khoảng 6 ms dù cùng một đoạn code? Lab 2.1 đo trên một **ảnh** đã nằm sẵn trong RAM ở dạng RGB. Lab này đo trên **frame video**: phải đổi màu từ YUV rồi mới đọc ra được. Camera thật giống trường hợp sau.

Số "Pre riêng" của cách 3 là lúc bắt GPU làm xong rồi mới bấm giờ. Khi chạy thật thì không cần chờ như vậy.

## Hiểu bên trong

```
Cách 1:  GPU/decoder --> canvas --getImageData--> RAM (RGBA) --vòng lặp JS--> tensor --chép lên--> GPU --> model
Cách 2:  decoder --copyTo--> RAM (YUV gốc) --C++ SIMD--> tensor --chép lên--> GPU --> model
Cách 3:  decoder --importExternalTexture--> GPU --shader--> GPUBuffer ---------------> model
```

- **Cách 1** chậm vì đi đường vòng: đổi ra RGBA, chép về RAM, xếp lại từng số một, rồi lại chép lên GPU.
- **Cách 2** bỏ được RGBA trung gian. Video vốn lưu ở dạng **YUV** (độ sáng riêng, màu riêng và chỉ bằng nửa độ phân giải), nên C++ đọc thẳng YUV rồi thu nhỏ, đổi màu, xếp lại trong một lượt.
- **Cách 3** không đưa pixel về RAM lần nào. `importExternalTexture` cho shader đọc thẳng frame, và `ort.Tensor.fromGpuBuffer` cho model đọc thẳng kết quả của shader. Điều kiện bắt buộc: shader phải dùng **đúng GPU device của ONNX Runtime** (`ort.env.webgpu.device`).

**Khi nào dùng cách nào:** có WebGPU thì cách 3. Phải chạy model trên CPU thì cách 2, vì lúc đó đưa ảnh lên GPU chẳng để làm gì.

## Đọc code theo thứ tự

| # | File | Đọc để hiểu |
| :-- | :-- | :-- |
| 1 | `shared/letterbox.js` | Đặt ảnh chữ nhật vào khung vuông |
| 2 | `shared/preprocess-gpu.js` | Shader đầu tiên của bạn, và cách nối nó với model |
| 3 | `wasm/preprocess.cpp` | Đọc YUV, SIMD |
| 4 | `shared/preprocess-wasm.js` | JS và C++ dùng chung một vùng nhớ thế nào |
| 5 | `lab3.1/worker.js` | Cách đo công bằng: đo trọn gói, và so kết quả với cách 1 |

`preprocess.wasm` đã biên dịch sẵn (4 KB). Sửa C++ thì chạy `wasm/build.sh`, cần cài Emscripten.

## Tự kiểm tra

1. Pre từ 17,8 xuống 2,8 ms. Nếu Infer giảm được một nửa thì lợi hơn hay kém hơn?
2. Vì sao không dùng cách 3 rồi chạy model bằng WASM?
3. Vì sao phải gọi `importExternalTexture` lại cho mỗi frame?
4. Video ghi "dải hẹp (16..235)". Nếu quên xử lý chuyện này thì sao?

<details><summary>Đáp án</summary>

1. Lợi hơn. Sau khi dùng cách 3, trọn gói còn khoảng 60 ms và phần lớn là Infer, nên giảm một nửa Infer bớt được chừng 25 ms trở lên. Đó là lý do Lap 04 quay sang tối ưu model.
2. Model chạy trên CPU cần tensor nằm trong RAM. Kết quả của shader nằm trên GPU, phải chép về (readback), mất đúng phần thời gian vừa tiết kiệm được.
3. Texture đó chỉ là "cửa sổ" nhìn vào một frame và hết hạn ngay sau lượt chạy. Nhờ vậy trình duyệt mới dám cho xem thẳng bộ nhớ của decoder mà không copy.
4. Trong video, màu đen được ghi là 16 và trắng là 235. Coi chúng như 0 và 255 thì ảnh bị xám, bớt tương phản: vẫn nhìn ra hình nhưng lệch với ảnh model đã học. Cột "Lệch pixel" sinh ra để bắt lỗi kiểu này.
</details>
