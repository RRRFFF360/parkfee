[English README](README.md)

# ParkFee（iOS，美国首发）

拍收费牌 → 确认规则 → 自动计时计费 → 开走后自动结束。界面随手机语言显示英文或中文。

## 装到 iPhone 上（Mac，免费 Apple 账号）

需要：macOS Tahoe 26.2 或更新、Xcode 26.4 或更新（App Store 免费下载）、Node（nodejs.org 的 LTS 版本）、数据线。免费账号装的 App 7 天后打不开，重做第 3 步的最后一步即可，停车记录会保留（不要先删 App）。

1. 解压后，打开“终端”，输入 `cd `（后面有空格），把 `ios` 文件夹拖进去，回车
2. 运行 `bash setup-mac.sh`，按提示给 App 起一个标识。完成后会自动打开 Xcode
3. 在 Xcode 里：
   - 菜单 Xcode > Settings > Accounts，登录你的 Apple 账号
   - 左侧点最上面的 ParkFee 工程，在 TARGETS 里选 **ParkFee**，打开 Signing & Capabilities，勾选 Automatically manage signing，Team 选你的名字（Personal Team）
   - 再选 **ExpoWidgetsTarget**，做同样的设置
   - 菜单 Product > Scheme > Edit Scheme > Run，把 Build Configuration 改成 **Release**。不改的话，拔掉数据线后 App 用不了
   - 用数据线连接 iPhone，在手机上点“信任”。在 Xcode 顶部的设备列表里选你的 iPhone，点 ▶
4. 在 iPhone 上：
   - 提示需要开发者模式时：设置 > 隐私与安全性 > 开发者模式，打开后重启，再点一次 ▶
   - 提示“不受信任的开发者”时：设置 > 通用 > VPN 与设备管理，点你的账号并信任

## 另一种方式：付费会员，在 Windows 上云端打包

需要：Node 22 或更新版本、Expo 账号（expo.dev，可免费注册）、付费的 Apple Developer Program 会员。必须用真机测试自动驶离，Expo Go 不行。

先确认会员有效：登录 developer.apple.com/account，查看会员资格和到期日。只有免费 Apple 账号时，下面的打包会失败。

1. 解压到一个短路径，例如 `C:\parkfee`。打开 `app.json`，把 `com.example.parkfee` 换成你自己的 ID，例如 `com.你的英文名.parkfee`。定下后不要再改
2. 在该文件夹里打开 PowerShell，依次运行：

```powershell
npm.cmd install
npm.cmd install -g eas-cli
$env:EAS_NO_VCS = "1"
eas.cmd login
eas.cmd init
eas.cmd device:create
eas.cmd build --platform ios --profile preview
```

3. `device:create` 会给出一个链接或二维码，用要测试的 iPhone 打开，按提示登记
4. `build` 会让你登录 Apple 账号，由它生成证书；问到要包含哪些设备时，选中刚登记的 iPhone
5. 完成后用 iPhone 打开给出的安装链接。如果提示需要开发者模式，到“设置 > 隐私与安全性 > 开发者模式”打开

以后换手机或加手机，要先登记，再重新打包。会员刚开通或刚续费时，Apple 处理新设备可能要 24–72 小时，期间打包可能失败，稍后重试即可。

## 收费牌识别

不需要服务器或密钥，照片不离开手机。手机用苹果自带的文字识别读出文字，代码逐个价格判断含义；iPhone 17 Pro 及同级机型再让自带模型看照片做选择题，用来互查。读不清会留空并请用户核对。细节见 `GEMINI.md` 和 `docs/HANDOFF.md`。

## 测试

- `npm test`：计费、驶离判断、收费牌解析，以及用模拟 iPhone 接口跑的后台流程
- `npm run typecheck`

## 路测清单（阶段 2 验收）

每次记录：场景、实际离场时间、App 判定的时间、是否正确。

- 取车开走：露天、地上车库、地下车库各若干次，共 50 次
- 步行离开后返回、步行后打车或坐公交、场内挪车：共 30 次，不允许误结束
- 停车期间从后台划掉 App、手机重启、飞行模式各测几次
- 满电开始停车 8 小时，记录 App 耗电

## 代码

- `core/`：计费与驶离判断，与网页版相同，不依赖 iOS
- `src/background.ts`：围栏、观察期、通知、锁屏
- `src/ParkingActivity.tsx`：锁屏与灵动岛
- `modules/parking-sense/`：Swift 原生模块（运动记录、车载蓝牙、时区）
- `core/understand.js`、`core/label.js`：把文字和位置变成收费标准；`core/parse.js` 是旧读法，用来互查
