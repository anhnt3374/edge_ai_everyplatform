#!/usr/bin/env bash
# Chạy go2rtc (kiêm web server) + camera giả. Ctrl+C để tắt cả hai.
#   ./scripts/run.sh [video.mp4]
set -euo pipefail
video=${1:+$(realpath "$1")}
cd "$(dirname "$0")/.."
[ -x bin/go2rtc ] || { echo "Chưa cài. Chạy ./scripts/setup.sh trước."; exit 1; }

trap 'kill $(jobs -p) 2>/dev/null || true' EXIT
./bin/go2rtc -config go2rtc.yaml &
sleep 1
./scripts/fake-camera.sh ${video:+"$video"} &

echo
echo "  Mở trình duyệt: http://127.0.0.1:1984/"
echo
wait -n   # một trong hai tiến trình chết thì dừng cả cụm
