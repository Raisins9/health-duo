# 两人好（Health Duo）— 微信开发者工具导入与云开发部署指南（DEPLOYMENT）

## 1. 本地预览与测试（无需 AppID 或密钥）

```bash
cd /home/antigravity/health-duo
npm install
npm run build:shared     # 同步 shared/ -> miniprogram/shared/ 并打包 9 个云函数 index.js
npm run typecheck        # TypeScript 严格检查
npm test                 # 运行全部 Vitest 自动化测试
npm run preview:web      # 启动浏览器交互预览版 http://localhost:4173
```

## 2. 导入微信开发者工具

1. 将 `project.private.config.example.json` 复制为 `project.private.config.json`，填入你的微信小程序 **AppID**（初期调试也可先用测试号）。
2. 在项目根目录执行一次 `npm run build:shared`，确保 `miniprogram/shared/` 与各云函数 `index.js` 已生成。
3. 打开 **微信开发者工具** → 导入项目 → 选择 `/home/antigravity/health-duo` 目录。
4. 点击顶部菜单：**工具 → 构建 npm**，生成 `miniprogram/miniprogram_npm/tdesign-miniprogram`。
5. 若暂未开通云开发，保持 `miniprogram/services/apiClient.ts` 中的 `USE_MOCK = true`，即可完整体验 90 天合成数据、语音/文字解析、截图确认、双人切换与趋势图。

## 3. 开通微信云开发 CloudBase 与部署云函数

1. 在微信开发者工具顶部点击 **云开发** → 创建环境（个人开发推荐选择基础套餐或免费体验环境），记录 **环境 ID（envId）**。
2. 运行数据库初始化脚本生成集合与索引清单：
   ```bash
   npm run init:db
   ```
   按输出指引在 **云开发控制台 → 数据库** 中创建 10 个集合并添加对应唯一/复合索引，并将**全部 10 个集合安全规则统一设为 `ADMINONLY`（仅云函数/管理端可读写）**（具体清单见 `docs/DATABASE.md`）。
3. 在 `cloudfunctions/` 目录下逐个右键选择 **上传并部署：云端安装依赖**（因已用 `esbuild` 内联 `shared/`，无需额外本地共享依赖）。
4. 将 `miniprogram/services/apiClient.ts` 中的 `CLOUD_ENV_ID` 填入真实环境 ID（保持 `ENABLE_DEV_MOCK = false`，生产构建不会同步 `shared/mock/` 假数据）。

## 4. 真实语音识别接入步骤

### 方案 A（推荐，免费）：微信官方「同声传译」插件（WechatSI）
1. 登录 [微信公众平台](https://mp.weixin.qq.com/) → 设置 → 第三方服务 → 插件管理 → 添加插件，搜索 **`微信同声传译`**（AppID：`wx069ba97219f66d99`）。
2. 确认审核通过后，在 `miniprogram/app.json` 中加入：
   ```json
   "plugins": {
     "WechatSI": {
       "version": "0.3.5",
       "provider": "wx069ba97219f66d99"
     }
   }
   ```
3. `miniprogram/services/speechProvider.ts` 会自动通过 `requirePlugin('WechatSI')` 启用实时流式语音转写，**无需改动业务代码**。

> 注意：本项目默认不在 `app.json` 预填 `plugins`，避免未开通插件的测试号导入时报错阻断编译。

### 方案 B（备用）：腾讯云一句话识别 ASR
1. 在腾讯云控制台开通 **语音识别（ASR）** 并创建子账号 API 密钥（仅授予 ASR 最小权限）。
2. 在 **云开发控制台 → 云函数 → `speechToText` → 函数配置 → 环境变量** 中填入 `.env.example` 中的 `ASR_PROVIDER=tencent`、`TENCENT_SECRET_ID`、`TENCENT_SECRET_KEY`。
3. 切勿将密钥写入任何小程序前端代码或 Git 仓库。

## 5. 真实大模型与截图视觉识别配置

1. 在云函数 `parseHealthInput` 的环境变量中配置 `LLM_PROVIDER=openai_compatible`、`LLM_API_BASE_URL`、`LLM_API_KEY`、`LLM_MODEL`、`AI_MONTHLY_QUOTA_PER_USER=120`。
2. 在云函数 `recognizeImage` 的环境变量中配置 `VISION_PROVIDER=openai_compatible`、`VISION_API_BASE_URL`、`VISION_API_KEY`、`VISION_MODEL`。
3. 未配置或关闭 AI 时，全部解析与手动记录仍可通过本地规则引擎稳定运行。

## 6. 订阅消息配置（可选）

1. 在微信公众平台 → 功能 → 订阅消息 → 选用适合的提醒模板（如健康记录/复查提醒）。
2. 将模板 ID 填入云函数环境变量与 `miniprogram/services/subscribeService.ts`。
3. 未获得用户订阅授权时，小程序自动将提醒保存在「我的 → 小程序内待办」中，绝不伪造已发送状态。
