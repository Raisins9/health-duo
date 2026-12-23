# 两人好（Health Duo）

供夫妻两人长期使用的私人家庭健康管理微信小程序（原生小程序 + TypeScript + TDesign Miniprogram + 微信云开发 CloudBase）及同源浏览器交互预览版。

> **核心理念**：每天记录尽量控制在 30 秒以内 · 缺失即“未记录”不当 0 · 无健康焦虑与排名 · 默认私密按字段共享 · 规则优先低成本可持续。

## 目录结构

- `miniprogram/` — 原生微信小程序源码（今日 / 趋势 / 中央语音悬浮按钮 / 我们 / 我的）
- `cloudfunctions/` — 9 个 CloudBase 云函数（`auth`, `family`, `healthRecord`, `speechToText`, `parseHealthInput`, `recognizeImage`, `statistics`, `report`, `export`）
- `shared/` — 双端共享核心内核（Schema、JSON 校验、中文自然语言与规则解析、单位与跨日睡眠换算、截图防误识校验、统计与办公模式对比、90 天双人合成数据、Mock 云引擎）
- `web-preview/` — 100% 复用 `shared/` 的浏览器交互预览版（Vite + TypeScript + Vanilla CSS）
- `tests/` — Vitest 自动化测试（覆盖全部 22 项核心场景）
- `docs/` — 完整产品与工程文档：
  - [PRD.md](./docs/PRD.md) · [ARCHITECTURE.md](./docs/ARCHITECTURE.md) · [DATABASE.md](./docs/DATABASE.md) · [DESIGN.md](./docs/DESIGN.md)
  - [ROADMAP.md](./docs/ROADMAP.md) · [TESTING.md](./docs/TESTING.md) · [DEPLOYMENT.md](./docs/DEPLOYMENT.md) · [PRIVACY.md](./docs/PRIVACY.md)
- `scripts/` — `sync-shared.mjs`（同步共享内核与打包云函数）与 `init-cloudbase-db.mjs`（数据库初始化清单）

## 快速开始

```bash
npm install
npm run build:shared   # 同步 shared/ 至小程序并打包 9 个云函数 index.js
npm run typecheck      # TypeScript 严格检查
npm test               # 运行全部自动化测试
npm run preview:web    # 启动浏览器交互预览版 (http://localhost:4173)
```

导入微信开发者工具、接入「微信同声传译」插件、配置腾讯云 ASR / 大模型 / CloudBase 部署详见 [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md)。
