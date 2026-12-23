# Lap 04: Model nhỏ hơn, và model của riêng mình

## Câu hỏi

- **Lab 4.1:** nén model lại còn một nửa hay một phần tư thì có nhanh hơn không, và có "ngu đi" không?
- **Lab 4.2:** không có sẵn model đọc biển số Việt Nam. Tự dạy một cái, mà không cần đi chụp và gán nhãn hàng nghìn biển số, được không?

## Chạy

`npm start`, rồi mở:

- <http://127.0.0.1:8020/lap04/lab4.1/>: bấm **Chấm điểm tất cả**, chờ gần 2 phút.
- <http://127.0.0.1:8020/lap04/lab4.2/>: bấm **Làm bài thi 14 ảnh**, hoặc đưa ảnh biển số của bạn vào.

## Lab 4.1: FP32, FP16, INT8

Model là hàng triệu con số (trọng số). FP32 ghi mỗi số bằng 4 byte, FP16 bằng 2 byte, INT8 bằng 1 byte, tức chỉ còn 256 nấc giá trị.

**YOLO11n**, chấm trên 50 ảnh:

| Bản | MB | FPS WebGPU | FPS WASM 4 thread | mAP |
| :-- | --: | --: | --: | --: |
| FP32 | 10,7 | 16,1 | 8,5 | 0,705 |
| FP16 | 5,4 | **22,4** | 8,5 | 0,710 |
| INT8 | 3,3 | 0,7 | **11,1** | 0,683 |
| INT8 làm ẩu | 3,2 | 0,6 | 10,9 | **0,000** |

**SFace**, chấm trên 40 khuôn mặt, so vector với bản FP32 (1 là giống hệt):

| Bản | MB | FPS WebGPU | FPS WASM 4 thread | Giống bản gốc, trung bình | Khuôn mặt tệ nhất |
| :-- | --: | --: | --: | --: | --: |
| FP32 | 38,6 | 42,6 | 38,3 | 1 | 1 |
| FP16 | 19,3 | 40,5 | 24,2 | 0,9996 | 0,9991 |
| INT8 | 9,9 | 2,6 | 25,1 | 0,98 | **0,78** |

### Kết quả nói gì

1. **Có WebGPU thì chọn FP16.** Tải nhẹ một nửa, YOLO nhanh hơn khoảng 40%, độ chính xác không đổi (0,710 so với 0,705 chỉ là dao động, không phải FP16 giỏi hơn).
2. **INT8 dành cho CPU, và phải đo.** Nó giúp YOLO nhanh hơn 30%, nhưng lại làm SFace **chậm đi**. Chênh lệch này không đoán trước được, chỉ đo mới biết.
3. **INT8 trên WebGPU là thảm họa: chậm hơn 20 lần.** Soi bằng profiler của Lab 2.2 thì thấy WebGPU không có phép `QuantizeLinear`. Cả 323 phép đó phải chạy trên CPU, nên mỗi frame dữ liệu bị chép từ GPU về 322 lần, tốn gần 1,7 giây. Đây chính là "rơi về CPU ở **giữa** graph" mà Lab 2.2 đã cảnh báo.
4. **Nén ẩu thì hỏng hoàn toàn.** Bản "làm ẩu" được 0 điểm mà **không báo lỗi gì**. Phần cuối của YOLO gộp chung tọa độ (0 tới 640) với độ tin cậy (0 tới 1) vào một bảng. Chia bảng đó thành 256 nấc thì mỗi nấc rộng khoảng 2,5, nên mọi độ tin cậy bị làm tròn về 0. Bản đúng để phần cuối lại ở FP32.
5. **Đừng chỉ nhìn trung bình.** INT8 của SFace trung bình 0,98 nghe rất ổn, nhưng có khuôn mặt chỉ còn 0,78. Người đó dễ bị nhận nhầm hơn.

Với tổ hợp quá chậm, trang chỉ đo tốc độ trên 5 ảnh rồi bỏ qua phần chấm điểm.

50 ảnh này lấy từ COCO128, là những ảnh YOLO **đã học**, nên 0,705 cao hơn năng lực thật. Dùng để so các bản với nhau thì được, đừng trích nó như độ chính xác của YOLO11n.

## Lab 4.2: Tự huấn luyện model đọc biển số

**Cách làm:** cho máy tự vẽ biển số giả, vì ảnh giả thì đáp án luôn đúng và muốn bao nhiêu cũng có. Rồi cố tình làm ảnh xấu đi cho giống camera thật: nghiêng, mờ, chói, bẩn, vỡ nét. Kỹ thuật này gọi là *domain randomization*.

```
synth.py: vẽ biển giả + làm xấu  ->  train.py: dạy model (CPU, tổng cộng gần 1 giờ)  ->  export.py: ONNX FP32 + FP16, chấm trên 14 ảnh THẬT
```

**Model** (`plate/model.py`): MobileNetV3-Small đã học sẵn từ ImageNet để nhìn nét và góc cạnh, cộng một lớp attention có 9 "ô trả lời". Mỗi ô tự tìm xem ký tự của mình nằm đâu trên ảnh, nên biển 1 dòng hay 2 dòng đều đọc được mà không cần tách dòng.

### Kết quả nói gì

Bài thi là 14 ảnh chụp thật mà model chưa từng thấy. Model qua 3 vòng, mỗi vòng **không** thêm ảnh thật nào, chỉ sửa cách vẽ biển giả:

| Vòng | Sửa gì trong `synth.py` | Đúng trên biển giả | Đúng cả biển, ảnh thật | Đúng từng ký tự |
| :-- | :-- | --: | --: | --: |
| 1 | Bản đầu | 93,1% | 6/14 | 108/122 |
| 2 | Mỗi ký tự nằm trong một ô rộng bằng nhau | 93,4% | 9/14 | 114/122 |
| 3 | Thêm nhòe ống kính và biển nhỏ 40 tới 90 px | 92,5% | **12/14** | **118/122** |

1. **Cột "biển giả" không cho biết gì cả.** Ba vòng đều khoảng 93%, trong khi ảnh thật tăng gấp đôi. Chấm trên dữ liệu giống lúc học thì luôn đẹp.
2. **Muốn sửa thì phải nhìn.** Ở vòng 1 model hay nhầm số 1 thành số 4 hay 7. Đặt biển giả cạnh biển thật mới thấy: trên biển thật số 1 hẹp và trống hai bên, còn biển giả lại kéo số 1 phình ra. Học thêm bao nhiêu bước cũng không chữa được lỗi đó.
3. **Điểm 12/14 hơi lạc quan.** Tôi đã nhìn 14 ảnh này rồi mới sửa bộ vẽ, nên chúng không còn hoàn toàn "chưa biết". Muốn có con số công bằng, hãy chấm trên ảnh của bạn.
4. **Trang web được 11/14**, kém Python 1 biển, vì canvas và OpenCV thu nhỏ ảnh hơi khác nhau. FP16 cho kết quả y như FP32.

**Biển phải rộng bao nhiêu pixel thì đọc được?** Thu nhỏ 14 ảnh trên rồi đọc lại:

| Biển rộng | 30 px | 40 px | 60 px | 100 px | 192 px |
| :-- | --: | --: | --: | --: | --: |
| Đúng cả biển | 2/14 | 7/14 | 9/14 | 10/14 | 12/14 |
| Đúng ký tự | 74% | 86% | 92% | 97% | 97% |

Ngoài đường còn thêm nhòe do xe chạy và vết nén của camera, nên thực tế sẽ kém hơn bảng này. Khi chọn chỗ đặt camera, hãy nhắm cho biển rộng **từ 100 px trở lên**.

## Đọc code theo thứ tự

| # | File | Đọc để hiểu |
| :-- | :-- | :-- |
| 1 | `quantize.py` | Cách tạo FP16, INT8, và vì sao phải chừa phần cuối của YOLO |
| 2 | `shared/metrics.js` | mAP và cosine tính thế nào |
| 3 | `lab4.1/worker.js` | Đo tốc độ và chấm điểm một model |
| 4 | `plate/synth.py` | Vẽ biển giả rồi làm xấu |
| 5 | `plate/model.py`, `plate/train.py` | Mạng và vòng huấn luyện |
| 6 | `shared/plate-reader.js` | Tìm biển, cắt ra, đọc chữ, đổi điểm số thành ký tự |

**Muốn tự huấn luyện lại:**

```bash
cd lap04/plate
./get_fonts.sh                                  # tải 10 font
../../.venv/bin/python synth.py xem_thu.jpg     # xem 40 biển giả trước đã
../../.venv/bin/python train.py                 # khoảng 30 phút, GHI ĐÈ ../weights/plate-ocr.pt
../../.venv/bin/python export.py                # xuất ONNX và chấm trên ảnh thật
```

Muốn dạy tiếp thay vì học từ đầu: `train.py 1200 ../weights/plate-ocr.pt`. File trọng số có sẵn là kết quả của 3 vòng (3000 + 1200 + 1200 bước), nên học một mạch từ đầu có thể ra kết quả khác.

## Tự kiểm tra

1. Vì sao INT8 cần 60 ảnh mẫu để nén, còn FP16 thì không?
2. Điện thoại có WebGPU nhưng mạng chậm. Chọn bản nào của YOLO11n?
3. Giả sử model đạt 93% trên biển giả nhưng chỉ 43% trên ảnh thật (đúng như vòng 1). Con số nào đáng tin, và phải làm gì tiếp?
4. Vì sao `CHARS` trong `shared/plate-reader.js` phải giống hệt trong `plate/synth.py`?

<details><summary>Đáp án</summary>

1. FP16 vẫn là số thực, chỉ kém chính xác hơn, nên đổi thẳng được. INT8 chỉ có 256 nấc, phải biết giá trị ở mỗi tầng nằm trong khoảng nào mới chia nấc hợp lý. ORT chạy thử các ảnh mẫu để đo khoảng đó. Ảnh mẫu không giống thực tế thì chia sai.
2. FP16. INT8 nhẹ hơn (3,3 so với 5,4 MB) nhưng gần như không chạy nổi trên WebGPU. Lưu vào OPFS (Lab 2.3) thì cũng chỉ phải tải một lần.
3. Con số trên ảnh thật. Khoảng cách giữa hai số cho biết ảnh giả còn khác ảnh thật ở điểm nào đó. Việc tiếp theo là đặt hai loại ảnh cạnh nhau, tìm chỗ khác và sửa bộ vẽ, chứ không phải tăng số bước huấn luyện.
4. Model chỉ trả về số thứ tự. Lệch bảng thì model đọc đúng mà chữ hiện ra vẫn sai, và không có lỗi nào được báo.
</details>
