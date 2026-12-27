// 免费 Apple 账号不能签名带远程推送权限的 App。本 App 只用本地通知，不需要它。
const { withEntitlementsPlist } = require('expo/config-plugins');
module.exports = config => withEntitlementsPlist(config, c => { delete c.modResults['aps-environment']; return c; });
