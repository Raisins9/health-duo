# 两人好（Health Duo）— 系统架构设计（ARCHITECTURE — v1.0 最基本版）

## 1. 极简零 AI 成本架构

最基本版以“**稳定上线、零第三方 AI 费用、非医疗合规**”为目标，采用 **原生微信小程序 + CloudBase（7 个云函数 + 8 个集合）+ 共享 TypeScript 业务内核** 架构：

```text
┌──────────────────────────────────────────────────────────┐
│  客户端层                                                  │
│  ├── miniprogram/ (原生小程序 + TS + TDesign + Canvas 2D)  │
│  └── web-preview/ (Vite + TS 浏览器交互预览版)             │
└──────────────────────────┬───────────────────────────────┘
                           │ 全异步 apiClient (生产不含 shared/mock/)
┌──────────────────────────▼───────────────────────────────┐
│  共享业务内核 shared/                                      │
│  ├── schema / validation (日常指标 Schema & 强类型校验)    │
│  ├── parser (中文数字 / 单位 / 跨日睡眠 / 纯规则解析器)    │
│  └── calculations (BMI / 7日均线 / 办公对比 / 周报 / 成就) │
└──────────────────────────┬───────────────────────────────┘
                           │ scripts/sync-shared.mjs (同步 + esbuild)
┌──────────────────────────▼───────────────────────────────┐
│  云开发后端 cloudfunctions/ (7 个活跃云函数)                │
│  auth / family / healthRecord / parseHealthInput /       │
│  statistics / report / export                            │
└──────────────────────────┬───────────────────────────────┘
                           │
┌──────────────────────────▼───────────────────────────────┐
│  微信云数据库 CloudBase DB (8 个 ADMINONLY 集合)           │
└──────────────────────────────────────────────────────────┘
```

## 2. 关键技术设计

1. **零成本语音与文字解析（键盘语音兜底 + WechatSI 可选增强）**：
   - **默认主入口（键盘语音兜底）**：首页醒目一句话输入框与底部抽屉默认引导使用手机键盘自带语音输入（微信键盘/搜狗/讯飞输入法），零插件依赖、零费用、免麦克风授权弹窗。
   - **可选增强（`WechatSISpeechProvider`）**：动态检测微信免费「同声传译」插件（`requirePlugin('WechatSI')`），开通后自动展示按住说话按钮；未开通时 `TextFallbackSpeechProvider` 静默隐藏录音按钮并引导使用键盘语音，不报错、不依赖腾讯云付费 ASR。
   - **`parseHealthInput`**：纯规则解析（`parseHealthInputRuleBased`），零外部大模型调用与延迟。
2. **数据隔离与事务一致性**：
   - 全部集合设为 `ADMINONLY`，仅通过云函数按 `wxContext.OPENID` 鉴权访问；响应统一映射为不可逆公共 `userId`（`usr_<hash>`）。
   - `healthRecord`、`family`、`export` 事务全部基于确定性 `_id` + `tx.collection(...).doc(id)` 实现，严格兼容真实 CloudBase 事务 API。
3. **无排名成就徽章引擎（`shared/calculations/achievements.ts`）**：
   - 纯确定性计算，基于已有健康记录实时生成 5 项个人徽章与 2 项夫妻陪伴徽章（仅在伴侣授权共享目标/运动时计算双人徽章，不做排名）。
4. **生产包瘦身与无假数据保证**：
   - `scripts/sync-shared.mjs` 默认排除 `shared/mock/`，确保合成数据 `seed90Days.ts` 不会进入微信小程序主包。
