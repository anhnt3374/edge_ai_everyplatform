#!/usr/bin/env bash
# Mở Chromium có bật WebGPU. Trên Linux, WebGPU thường phải bật bằng cờ.
bin=$(command -v google-chrome || command -v chromium || ls -d ~/.cache/ms-playwright/chromium-*/chrome-linux64/chrome 2>/dev/null | tail -1)
[ -n "$bin" ] || { echo "Không tìm thấy Chrome. Cài Google Chrome, hoặc chạy: npx playwright install chromium"; exit 1; }
# --ozone-platform=x11: trên máy dùng Wayland, Chromium tắt Vulkan, kéo theo mất WebGPU. Chạy qua X11 thì có.
# Profile riêng: nếu dùng chung với Chrome đang mở thì các cờ bên dưới bị bỏ qua.
exec "$bin" --user-data-dir="$HOME/.cache/edge-ai-lab-chrome" --no-first-run \
  --ozone-platform=x11 --enable-unsafe-webgpu --enable-features=Vulkan --use-angle=vulkan --ignore-gpu-blocklist \
  "${1:-http://127.0.0.1:8020/}"
