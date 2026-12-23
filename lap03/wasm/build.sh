#!/usr/bin/env bash
# Biên dịch preprocess.cpp -> preprocess.wasm. File .wasm đã có sẵn, chỉ cần chạy lại khi sửa C++.
# Cần Emscripten: https://emscripten.org/docs/getting_started/downloads.html (khoảng 1,6 GB)
set -euo pipefail
cd "$(dirname "$0")"
command -v emcc >/dev/null || { echo "Thiếu emcc. Cài emsdk rồi chạy: source emsdk_env.sh"; exit 1; }
# -msimd128: bật lệnh SIMD. --no-entry: đây là thư viện, không có hàm main.
emcc preprocess.cpp -O3 -msimd128 --no-entry -sSTANDALONE_WASM -sINITIAL_MEMORY=32MB \
  -sEXPORTED_FUNCTIONS=_input_ptr,_input_capacity,_output_ptr,_preprocess -o preprocess.wasm
ls -l preprocess.wasm
