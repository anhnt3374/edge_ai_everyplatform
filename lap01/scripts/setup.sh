#!/usr/bin/env bash
# Tải công cụ + tạo video mẫu. Chỉ cần chạy 1 lần (chạy lại cũng không sao).
set -euo pipefail
cd "$(dirname "$0")/.."

GO2RTC_VERSION=v1.11.0
HLSJS_VERSION=1.5.20

mkdir -p bin vendor
command -v ffmpeg >/dev/null || { echo "Thiếu ffmpeg: sudo apt install ffmpeg"; exit 1; }

if [ ! -x bin/go2rtc ]; then
  case "$(uname -m)" in
    x86_64)  arch=amd64 ;;
    aarch64) arch=arm64 ;;
    *) echo "Chưa hỗ trợ kiến trúc $(uname -m)"; exit 1 ;;
  esac
  echo "Tải go2rtc $GO2RTC_VERSION ($arch)..."
  curl -fL "https://github.com/AlexxIT/go2rtc/releases/download/$GO2RTC_VERSION/go2rtc_linux_$arch" -o bin/go2rtc.tmp
  chmod +x bin/go2rtc.tmp && mv bin/go2rtc.tmp bin/go2rtc
fi

if [ ! -f vendor/hls.min.js ]; then
  echo "Tải hls.js $HLSJS_VERSION..."
  curl -fL "https://cdn.jsdelivr.net/npm/hls.js@$HLSJS_VERSION/dist/hls.min.js" -o vendor/hls.min.js.tmp
  mv vendor/hls.min.js.tmp vendor/hls.min.js
fi

if [ ! -f lab1.2/sample.mp4 ]; then
  echo "Tạo video mẫu 720p 30 FPS cho Lab 1.2..."
  ffmpeg -hide_banner -loglevel error -y -f lavfi -i testsrc2=size=1280x720:rate=30 -t 20 \
    -c:v libx264 -preset veryfast -pix_fmt yuv420p -g 30 -movflags +faststart lab1.2/sample.mp4
fi
echo "Xong. Chạy tiếp: ./scripts/run.sh"
