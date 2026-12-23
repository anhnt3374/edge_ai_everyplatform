#!/usr/bin/env bash
# Tải 10 font chữ hẹp, nét giống biển số (Google Fonts, giấy phép OFL). Chỉ cần khi muốn huấn luyện lại.
set -euo pipefail
cd "$(dirname "$0")"; mkdir -p fonts
BASE=https://raw.githubusercontent.com/google/fonts/main/ofl
for f in barlowcondensed/BarlowCondensed-SemiBold barlowsemicondensed/BarlowSemiCondensed-SemiBold \
  sairacondensed/SairaCondensed-SemiBold sairaextracondensed/SairaExtraCondensed-SemiBold bebasneue/BebasNeue-Regular \
  pathwaygothicone/PathwayGothicOne-Regular khand/Khand-SemiBold \
  oswald/Oswald%5Bwght%5D robotocondensed/RobotoCondensed%5Bwght%5D antonio/Antonio%5Bwght%5D; do
  name=$(basename "$f"); name=${name%%%5B*}
  [ -f "fonts/$name.ttf" ] || curl -sfL "$BASE/$f.ttf" -o "fonts/$name.ttf"
done
ls fonts
