# 两人好（Health Duo）— 最基本版（v1.0）部署与微信发布指南（DEPLOYMENT）

## 1. 本地同步构建与自动化测试

```bash
npm install
npm run build:shared     # 同步 shared/（排除 mock）-> miniprogram/shared/ 并打包 7 个活跃云函数 index.js
npm run typecheck        # TypeScript 严格检查
npm test                 # 运行全部 Vitest 自动化测试
npm run preview:web      # 可选：启动浏览器交互预览版 http://localhost:4173
```

## 2. 导入微信开发者工具

1. 将 `project.private.config.example.json` 复制为 `project.private.config.json`，填入你的微信小程序真实 **AppID**（或发布前替换 `project.config.json` 的 `appid`）。
2. 在项目根目录执行一次 `npm run build:shared`，确保 `miniprogram/shared/`（不含假数据）与 7 个活跃云函数 `index.js` 已生成。
3. 打开 **微信开发者工具** → 导入项目目录。
4. 点击顶部菜单：**工具 → 构建 npm**，生成 `miniprogram/miniprogram_npm/tdesign-miniprogram`。

## 3. 开通微信云开发 CloudBase 与部署 7 个云函数

1. 在微信开发者工具顶部点击 **云开发** → 创建环境，记录 **环境 ID（envId）**。
2. 将真实 `envId` 填入：
   - `miniprogram/services/apiClient.ts` 中的 `CLOUD_ENV_ID`（保持 `ENABLE_DEV_MOCK = false`）
   - `cloudbaserc.json` 中的 `envId`
3. 运行数据库初始化清单脚本：
   ```bash
   npm run init:db
   ```
   按输出在 **云开发控制台 → 数据库** 中创建 **8 个集合**（`users`、`families`、`family_invites`、`health_records`、`encouragements`、`stats_cache`、`reminders`、`audit_logs`）及对应索引，并将**全部 8 个集合安全规则统一设为 `ADMINONLY`（仅云函数/管理端可读写）**。
4. 仅部署以下 **7 个活跃云函数**（右键选择 **上传并部署：云端安装依赖**）：
   - `auth`、`family`、`healthRecord`、`parseHealthInput`、`statistics`、`report`、`export`
   - **无需部署**已停用的 `speechToText` 和 `recognizeImage`。
5. 为 `auth` 和 `family` 云函数开通微信内容安全云调用权限：在其目录下配置 `config.json`：
   ```json
   {
     "permissions": {
       "openapi": ["security.msgSecCheck"]
     }
   }
   ```

## 4. 零成本语音输入方案（手机键盘语音默认兜底 + WechatSI 可选增强）

最基本版**不需要腾讯云 ASR 密钥、大模型密钥或视觉识别密钥**，采用“手机键盘自带语音默认可用 + 微信同声传译按需增强”双通道：

### 默认方案（开箱即用，零成本、零插件审核）
- 首页顶部内置醒目的一句话快速记录输入框与 3 条可点示例，用户点开输入框后直接使用手机键盘自带语音输入（**微信键盘 / 搜狗输入法 / 讯飞输入法**等）说话转文字，再点击「解析」→「确认保存」即可完成记录。
- 未开通 `WechatSI` 插件时小程序**不报错**，自动隐藏插件按住说话按钮并温和引导使用键盘语音。

### 可选增强：微信免费「同声传译」插件（WechatSI）
1. 登录 [微信公众平台](https://mp.weixin.qq.com/) → 设置 → 第三方服务 → 插件管理 → 添加插件，搜索 **`微信同声传译`**（AppID：`wx069ba97219f66d99`，官方配额内免费）。
2. 审核通过后，在 `miniprogram/app.json` 中加入：
   ```json
   "plugins": {
     "WechatSI": {
       "version": "0.3.5",
       "provider": "wx069ba97219f66d99"
     }
   }
   ```
3. `miniprogram/services/speechProvider.ts` 会自动检测 `requirePlugin('WechatSI')` 启用按住说话，同时保留首页键盘语音入口。

## 5. 微信公众平台隐私与提审配置

1. **用户隐私保护指引**：在微信公众平台申报麦克风录音（开通 WechatSI 时）、写入剪贴板（JSON/CSV 导出）与可选订阅消息。小程序已内置 `<privacy-popup>` 与 `wx.openPrivacyContract()`。
2. **订阅消息（可选）**：如需习惯/周报提醒，在公众平台选用非医疗生活提醒模板并填入 `miniprogram/services/subscribeService.ts`；未配置时自动降级为小程序内待办。
3. **服务类目**：选择「工具 → 备忘录 / 信息查询」或生活习惯记录类非医疗类目，勿选择医疗健康类目。

## 6. 正式发布成本说明（双人长期使用）

| 项目 | 计费方式 | 预估月成本 |
| --- | --- | --- |
| 微信小程序（个人主体） | 注册免费（如需认证另按微信官方标准） | **¥0** |
| 语音输入（手机键盘语音 + 可选 WechatSI） | 手机键盘自带语音默认兜底，WechatSI 官方插件按需开通 | **¥0 / 月** |
| 规则引擎 / 趋势 / 周报 / 成就 | 纯确定性计算，零外部大模型/视觉/ASR API | **¥0 / 月** |
| 微信云开发 CloudBase | 7 个轻量云函数 + 8 个集合，双人日均 20~40 次读写 | **¥0 ~ ¥19.9 / 月** |
| **合计** | **无任何第三方密钥与 AI 账单风险** | **约 ¥0 ~ ¥19.9 / 月** |
