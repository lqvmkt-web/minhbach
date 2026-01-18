
# Hướng dẫn Cài đặt & Cấu hình Hệ thống Camera VAR cho Bida

Tài liệu này hướng dẫn chi tiết cách thiết lập hệ thống Camera hỗ trợ Replay, Slow Motion và Zoom cho phần mềm quản lý Bida Bàn.

## 1. Yêu cầu Hệ thống

### Phần cứng
- **Camera**: IP Camera hỗ trợ giao thức RTSP (Khuyên dùng: Hikvision hoặc Dahua).
  - Độ phân giải: 1080p (2MP) hoặc 4MP.
  - Tốc độ khung hình (FPS): 60fps (Để tua chậm mượt mà). Nếu dùng 30fps vẫn được nhưng sẽ hơi giật khi slow motion.
  - Ống kính: 2.8mm (Góc rộng để bao quát bàn).
- **Máy tính (Server)**:
  - Máy tính thu ngân hiện tại.
  - RAM: Tối thiểu 8GB (Để buffer video).
  - Mạng: Kết nối mạng dây (LAN) cho Camera và PC để đảm bảo độ trễ thấp nhất.

### Phần mềm
- **Go2RTC**: Phần mềm Streaming Server nhẹ, miễn phí, mã nguồn mở.

## 2. Cài đặt Go2RTC

### Bước 1: Tải về
1. Truy cập [Github Go2RTC Releases](https://github.com/AlexxIT/go2rtc/releases).
2. Tải file `go2rtc_win64.zip` (hoặc phiên bản tương ứng với Windows của bạn).
3. Giải nén vào một thư mục, ví dụ: `C:\go2rtc`.

### Bước 2: Cấu hình `go2rtc.yaml`
1. Trong thư mục `C:\go2rtc`, tạo mới một file tên là `go2rtc.yaml` (nếu chưa có).
2. Mở file bằng Notepad và dán nội dung sau:

```yaml
api:
  listen: ":1984" # Cổng giao diện quản lý web

streams:
  # Cấu hình cho từng bàn bida (Thay đối IP và mật khẩu tương ứng)
  
  # Ví dụ Bàn 1 (Hikvision)
  # admin: Mặc định
  # password: Mật khẩu camera (thường dán dưới đáy Cam hoặc do thợ set)
  # 192.168.1.101: IP của Camera
  ban01: 
    - rtsp://admin:password@192.168.1.101:554/Streaming/Channels/101
    - ffmpeg:ban01#video=h264#hardware # Tự động chuyển mã nếu cần

  # Ví dụ Bàn 2
  ban02: 
    - rtsp://admin:password@192.168.1.102:554/Streaming/Channels/101

  # Ví dụ Bàn 3 (Dahua)
  ban03:
    - rtsp://admin:password@192.168.1.103:554/cam/realmonitor?channel=1&subtype=0
```

### Bước 3: Chạy Go2RTC
1. Chạy file `go2rtc.exe`.
2. Mở trình duyệt web, truy cập: `http://localhost:1984`.
3. Nếu thấy danh sách các stream (ban01, ban02...) hiện ra và bấm vào xem được ("stream") là thành công.

## 2.1 Cài đặt Tự khởi động (Chạy ngầm)
Để Go2RTC tự chạy khi mở máy và không hiện cửa sổ đen:
1. Đã có file `run_go2rtc_hidden.vbs` được tạo trong thư mục dự án (e:\app\Smido\run_go2rtc_hidden.vbs).
2. Nhấn tổ hợp phím `Windows + R`, nhập `shell:startup` và nhấn Enter. Thư mục Startup sẽ mở ra.
3. Copy file `run_go2rtc_hidden.vbs` và Paste vào thư mục Startup này.
4. Khởi động lại máy để kiểm tra.

## 3. Tích hợp vào Phần mềm Quản lý (Smido)

### Thông số URL cho phần mềm
Sau khi Go2RTC chạy, nó sẽ cung cấp các đường dẫn stream chuẩn web.

Định dạng URL để nhập vào phần mềm:
- **Ưu tiên (HLS - Hỗ trợ tua lại):**
  `http://localhost:1984/api/stream.m3u8?src=ban01`
  *(Thay `ban01` bằng tên stream bạn đặt trong file yaml)*

- **Độ trễ thấp nhất (WebRTC - Không tua lại):**
  `http://localhost:1984/api/stream.webrtc?src=ban01`

- **Link Mp4 (Thay thế):**
  `http://localhost:1984/api/stream.mp4?src=ban01`

### Cấu hình trong App Bida
1. Đăng nhập vào Admin.
2. Vào **Quản lý Bàn**.
3. Chọn Bàn cần cài đặt (Ví dụ Bàn 1).
4. Tìm trường **Camera URL**.
5. Nhập link: `http://localhost:1984/api/stream.m3u8?src=ban01`
6. Lưu lại.

## 4. Hướng dẫn sử dụng Tính năng VAR (Trên Bảng điểm)

Khi vào trận đấu (Scoreboard), Camera sẽ hiển thị ở góc hoặc màn hình phụ.

- **ZOOM**: Lăn chuột giữa vào camera để Zoom vào vị trí bi. Kéo thả chuột để di chuyển vùng nhìn.
- **REPLAY**: Bấm nút **-10s**, **-5s** để xem lại tình huống vừa xảy ra (Ví dụ xem có chạm bi hay không).
- **SLOW MOTION**: Bấm nút **SLOW** (hoặc biểu tượng đồng hồ) để phát chậm 0.5x, 0.25x giúp soi kỹ hơn.
- **LIVE**: Bấm nút LIVE để quay lại thời gian thực.
