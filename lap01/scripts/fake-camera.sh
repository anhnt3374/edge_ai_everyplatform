#!/usr/bin/env bash
# Camera giả: FFmpeg sinh hình -> nén H.264 -> đẩy RTSP vào go2rtc (stream "cam_fake").
#
#   ./scripts/fake-camera.sh              # hình test
#   ./scripts/fake-camera.sh video.mp4    # lặp vô hạn 1 file MP4
#
# Mỗi frame được "đóng dấu" thời điểm sinh ra ở góc trên bên trái, dạng mã vạch:
#   18 ô vuông 32x32 = [trắng][đen] + 16 bit (bit cao trước) của (epoch_ms mod 65536)
# Trình duyệt đọc lại mã này để tính độ trễ (xem lab1.1/latency.js).
set -euo pipefail
RTSP_URL=${RTSP_URL:-rtsp://127.0.0.1:18554/cam_fake}
CELL=32

if [ $# -gt 0 ]; then
  input=(-re -stream_loop -1 -i "$1")
else
  input=(-re -f lavfi -i testsrc2=size=1280x720:rate=30)
fi

# Gốc thời gian: bội số gần nhất của 65536 ms, để (t*1000) mod 65536 == epoch_ms mod 65536.
now_ms=$(date +%s%3N)
base_ms=$(( now_ms / 65536 * 65536 ))

# setpts gán PTS = giờ thật của máy; nhờ đó biến t trong drawbox chính là đồng hồ.
vf="scale=1280:720,fps=30,settb=1/90000,setpts=(RTCTIME/1000-$base_ms)/1000/TB"
vf+=",drawbox=x=0:y=0:w=$((18 * CELL)):h=$CELL:color=black:t=fill"
vf+=",drawbox=x=0:y=0:w=$CELL:h=$CELL:color=white:t=fill"
for i in $(seq 0 15); do
  div=$(( 1 << (15 - i) ))
  # Ô thứ i chỉ được tô trắng khi bit tương ứng = 1.
  vf+=",drawbox=x=$(( (i + 2) * CELL )):y=0:w=$CELL:h=$CELL:color=white:t=fill"
  vf+=":enable='mod(floor(floor(t*1000+0.5)/$div),2)'"
done
vf+=",drawtext=text='%{localtime\\:%H\\\\\\:%M\\\\\\:%S}':x=20:y=60:fontsize=48:fontcolor=white:box=1:boxcolor=black"

# zerolatency = không B-frame, không lookahead. -g 30 = 1 keyframe/giây.
exec ffmpeg -hide_banner -loglevel warning "${input[@]}" -an -vf "$vf" -fps_mode passthrough -enc_time_base 1:90000 \
  -c:v libx264 -preset ultrafast -tune zerolatency -profile:v baseline -pix_fmt yuv420p \
  -g 30 -b:v 3M -f rtsp -rtsp_transport tcp "$RTSP_URL"
