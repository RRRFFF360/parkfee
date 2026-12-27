#!/bin/bash
# 在 Mac 上准备 ParkFee 工程，最后打开 Xcode。可以重复运行。
set -e
cd "$(dirname "$0")"
stop() { echo; echo "✗ $1"; exit 1; }
[ "$(uname)" = "Darwin" ] || stop "请在 Mac 上运行。"
XV=$(xcodebuild -version 2>/dev/null | awk 'NR==1{print $2}') || true
[ -n "$XV" ] || stop "没有找到 Xcode。请从 App Store 安装，打开一次并完成初始设置；如果已安装，运行：sudo xcode-select -s /Applications/Xcode.app"
awk -v v="$XV" 'BEGIN{split(v,a,"."); exit !(a[1]>26 || (a[1]==26 && a[2]>=4))}' || stop "Xcode 版本是 $XV，需要 26.4 或更新版本。"
command -v node >/dev/null || stop "没有找到 Node。请到 nodejs.org 安装 LTS 版本，然后重开终端。"
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a===22&&b>=13||a===24&&b>=3||a>=26?0:1)' || stop "Node 版本是 $(node -v)，请到 nodejs.org 安装最新 LTS 版本。"
if grep -q 'com.example.parkfee' app.json; then
  read -r -p "给 App 起一个唯一标识，只用小写英文和数字（例如 lily2026）：" NAME
  [[ "$NAME" =~ ^[a-z][a-z0-9]{2,30}$ ]] || stop "标识要以小写字母开头，只能包含小写字母和数字，至少 3 位。"
  NAME="$NAME" node -e 'const f=require("fs");f.writeFileSync("app.json",f.readFileSync("app.json","utf8").replace("com.example.parkfee","com."+process.env.NAME+".parkfee"))'
fi
echo "→ 安装依赖"; npm install --no-audit --no-fund
echo "→ 生成 iOS 工程（第一次较慢；如果询问是否安装 CocoaPods，选 Yes）"; npx expo prebuild -p ios
[ -d ios/ParkFee.xcworkspace ] || stop "iOS 工程没有生成完整，请把上面的输出发给帮你开发的 AI。"
echo; echo "✓ 准备好了，正在打开 Xcode。接下来按 README 的第 3 步操作。"
open ios/ParkFee.xcworkspace
