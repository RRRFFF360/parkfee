# ParkFee：iOS 停车计费 App

拍收费牌 → 立刻计时 → 显示当前费用和下次涨价 → 开车离开后自动结束。首发美国，先做 iOS。
这个项目之前由 Claude 开发，现在由你接手。开工前先读 `docs/HANDOFF.md`。

## 和用户合作
- 用户是开发新手，用中文交流。每次只给一两步，说清点哪里、会看到什么。能自己在终端做的就自己做。
- 用户最看重两点：**极致快捷**，以及**不要看到一个问题改一个问题，要想得大一点**。
- 说实话：没在真机上验证过的，不要说成“已经好了”。准确率只报没见过的照片的首次成绩。
- 密码、验证码、Apple 账号登录、付费都由用户自己做。

## 不能破坏的规则
1. **不确定时提示，绝不给错价。** 未知条款保留 `null`，费用显示区间或“—”。
2. **宁可漏判，也不误结束计时。** 走路离开、打车离开、场内挪车都不能结束；自动结束后必须能撤销。
3. **算钱只在 `core/engine.js`。** 模型不能算钱，也不能提供牌子文字里找不到的价格或时长。
4. **按下快门就开始计时**，读牌、找地点、核对都放到后面。
5. 优先用免费的手机自带能力。加任何收费的云端 AI 前，先问用户并说明费用。
6. 照片和位置轨迹默认不离开手机。

## 不要动
- `ios/ParkFee.xcodeproj` 里的签名设置，以及 `app.json` 的 `bundleIdentifier`（`com.richard2026.parkfee`）。
- **不要运行 `npx expo prebuild --clean`**，会清掉签名和 Release 设置。只有增删原生依赖或改 `app.json`/`plugins` 时才需要 `npx expo prebuild -p ios`，做之前先备份 `ios/` 并告诉用户。
- 不要让用户删除手机上的 App，停车记录在里面。

## 命令
```
npm test              # 计费、驶离、读牌、模拟手机流程
npm run typecheck
npm run score         # 26 张真实照片的识别结果评分
npm run build:check   # 只检查 Xcode 能否编译，不签名
```
改完代码的顺序：typecheck → test → score（如果动了读牌）→ build:check → 装到手机。
改了会装到手机的内容，就更新 `src/scan.ts` 的 `VERSION`。用户用 Settings 里的版本号确认装的是新版。

装到手机（用户插好线并解锁）：
```
xcrun devicectl list devices
xcodebuild -workspace ios/ParkFee.xcworkspace -scheme ParkFee -configuration Release -destination 'id=<设备ID>' -derivedDataPath build/xcode -allowProvisioningUpdates build
xcrun devicectl device install app --device <设备ID> build/xcode/Build/Products/Release-iphoneos/ParkFee.app
```
如果命令行签名失败，就让用户在 Xcode 里点 ▶。免费账号装的 App 7 天后打不开，重装即可，数据保留。

## 代码在哪
- `core/`：纯 JavaScript，不依赖手机，`npm test` 直接测
  - `engine.js` 计费、涨价时间、未知条款区间；`sense.js`、`detector.js` 驶离判断
  - `understand.js` 读牌总流程 `readSign`；`label.js` 判断每个价格的含义；`parse.js` 旧的整牌读法，用来互查
  - `bench*.js` 66 道自编题；`real-*.json` 真实照片的文字识别结果
- `src/App.tsx` 全部界面（`shoot` 是拍照即计时，`LiveCheck` 是核对卡片）；`background.ts` 定位、围栏、通知、锁屏；`scan.ts` 调用读牌并生成识别详情；`i18n.ts` 中英文案；`store.ts` 本地存储
- `modules/parking-sense/ios/ParkingSenseModule.swift`：文字识别、自带模型、运动记录、附近停车场
- `sim/`：用假的手机接口跑 `background.ts` 和 `scan.ts`

界面文案每条都要有英文和中文，按钮用具体动作命名。
