# 两人好（Health Duo）— 系统架构设计（ARCHITECTURE）

## 1. 整体架构（双端同源 + 极简低成本）

为了避免两人使用场景引入 Redis、独立服务器或微服务，整体采用 **原生微信小程序 + 微信云开发 CloudBase（Serverless）+ 共享 TypeScript 业务内核** 架构。

```text
┌──────────────────────────────────────────────────────────┐
│  客户端层                                                  │
│  ├── miniprogram/ (原生小程序 + TS + TDesign + Canvas 2D)  │
│  └── web-preview/ (Vite + TS + Vanilla CSS 浏览器预览版)   │
└──────────────────────────┬───────────────────────────────┘
                           │ apiClient (自动切换 live / mock)
┌──────────────────────────▼───────────────────────────────┐
│  共享业务内核 shared/                                      │
│  ├── schema / validation (JSON Schema & 生理范围校验)      │
│  ├── parser (中文数字 / 日期 / 单位 / 意图 / 规则主引擎)    │
│  ├── parser/llmExtractor (脱敏大模型适配器 + 规则回退)      │
│  ├── parser/imageExtractionValidator (截图防误识与防重)    │
│  ├── calculations (BMI / 7日均线 / 覆盖率 / 办公对比/周报) │
│  └── mock (90天双人合成数据 + 事务级 Mock 云引擎)           │
└──────────────────────────┬───────────────────────────────┘
                           │ scripts/sync-shared.mjs (同步 + esbuild)
┌──────────────────────────▼───────────────────────────────┐
│  云开发后端 cloudfunctions/ (9 个云函数)                    │
│  auth / family / healthRecord / speechToText /           │
│  parseHealthInput / recognizeImage / statistics /        │
│  report / export                                         │
└──────────────────────────┬───────────────────────────────┘
                           │
┌──────────────────────────▼───────────────────────────────┐
│  微信云数据库 CloudBase DB + 临时云存储（处理完即删）        │
└──────────────────────────────────────────────────────────┘
```

## 2. 可替换 Provider 接口设计

1. **`ISpeechProvider`（语音转文字，与健康解析严格解耦）**：
   - `WechatSISpeechProvider`：优先使用微信官方「同声传译」插件（AppID: `wx069ba97219f66d99`，免费、实时流式转写）。因未开通插件的测试号直接写入 `app.json` 会阻断编译，采用运行时动态 `requirePlugin('WechatSI')` 检测。
   - `CloudAsrSpeechProvider`：WechatSI 不可用时，使用 `wx.getRecorderManager()` 录制 16kHz 音频上传临时云存储，调用 `speechToText` 云函数接入腾讯云 ASR，识别完毕在 `finally` 块中立即删除临时音频。
   - `TextFallback`：麦克风权限拒绝、无网络或离线时无缝切换纯文字输入。

2. **`LlmProvider`（复杂语义结构化提取）**：
   - **规则优先**：简单数字、常见多指标、饮水增量/累计、跨日睡眠、修改纠错均在本地规则引擎完成（耗时 < 5ms，成本 ¥0）。
   - **按需增强**：仅在规则引擎未完全命中或置信度低于阈值、且用户已开启 AI 授权、且月度额度未超限时调用。
   - **隐私脱敏**：发往大模型前剥离 `ownerId`、`openId`、昵称与医院名等无关个人信息。
   - **失败回退**：超时、429 或网络异常时自动返回规则解析结果，绝不阻塞记录流程。

3. **`VisionProvider`（健康截图多模态识别）**：
   - 统一输出 `ImageCandidate[]`，必须经过 `imageExtractionValidator` 校验（拦截全年/7日平均、区分热量目标与实际动态消耗、指纹防重），且云函数在 `finally` 中删除临时截图。

## 3. 离线队列与幂等设计

- 小程序与浏览器预览版共享 `appStore` 离线队列：无网络时记录先写入本地存储并生成 `idempotencyKey`；网络恢复后按序重放至 `healthRecord` 云函数，服务端依据 `(ownerId, idempotencyKey)` 唯一索引去重，杜绝重复写入。

## 4. 跨端共享构建机制（`scripts/sync-shared.mjs`）

- 将 `shared/` 原样同步到 `miniprogram/shared/`，适配微信开发者工具 `miniprogramRoot` 编译限制。
- 使用 `esbuild` 将 `cloudfunctions/<name>/src/index.ts`（含所引用的 `shared/` 模块）打包为独立的 CommonJS `cloudfunctions/<name>/index.js`，同时生成 `package.json`（声明 `wx-server-sdk` 依赖），可直接右键上传部署。

## 5. 双人家庭月度成本估算（人民币）

| 资源项 | 双人日常用量估算 | 单价 / 免费额度参考 | 预估月成本 |
| --- | --- | --- | --- |
| 微信云开发基础版 / 体验额度 | 2 人每日约 40 次读写，月计 ~1,200 次 | 个人体验版或基础套餐 | **¥0 ~ ¥19.9 / 月** |
| 微信同声传译插件（WechatSI） | 每日 6~10 次语音，月计 ~250 次 | 官方插件配额内免费 | **¥0 / 月** |
| 腾讯云一句话识别 ASR（备用） | 仅插件降级时使用，~250 次/月 | 免费资源包或约 ¥0.002/次 | **¥0 ~ ¥0.5 / 月** |
| 大模型结构化提取（按需） | 约 20% 复杂语句走模型，~60 次/月 | 混元 Lite/Turbo 约 ¥0.001~0.005/次 | **¥0 ~ ¥1 / 月** |
| 多模态截图识别 | 每周约 3~5 张，~20 张/月 | 视觉模型按图计费约 ¥0.02~0.05/张 | **¥0.4 ~ ¥1 / 月** |
| **合计** | **2 位长期活跃用户** | — | **约 ¥0.4 ~ ¥22.4 / 月**（规则+WechatSI 模式下核心 AI 成本可趋近 **¥0**） |

> 估算依据：按夫妻每人每天 3~5 条记录、80% 以上由本地规则解析与 WechatSI 免费插件处理计算，云函数仅按实际触发计费，无常驻主机费用。
