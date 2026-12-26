# 两人好（Health Duo）— 最基本版（v1.0 正式发布版）

供夫妻两人长期使用的私人日常健康习惯记录微信小程序（原生小程序 + TypeScript + TDesign Miniprogram + 微信云开发 CloudBase）及同源浏览器交互预览版。

> **核心理念**：30 秒内完成日常记录 · 缺失即“未记录”不当 0 · 纯规则零 AI 费用 · 无排名无焦虑 · 默认私密 6 项按字段共享 · 非医疗纯生活习惯记录工具。

## 最基本版（v1.0 MVP）功能范围

- **保留核心**：
  - 今日看板（体重与 7 日均线、活动/锻炼/饮水三圆环、步数/热量/睡眠、快捷喝水、办公模式、未戴手表标记）
  - 语音与文字快捷记录：**首页醒目一句话输入框，主推手机键盘自带语音输入（微信键盘/搜狗/讯飞输入法，零配置免审核）+ 可选免费「微信同声传译」插件（WechatSI）增强**，后端采用**纯规则引擎**（支持中文数字、斤↔kg、升↔ml、多运动拆分、跨日睡眠、饮水增量/累计、纠错修改与撤销）
  - 长期趋势（7天 / 30天 / 90天 / 1年）、居家办公 vs 办公室对比、**每周健康总结（周报）**
  - 夫妻双人空间（「我们」）：15 分钟一次性邀请码（严格 2 人上限与单家庭约束）、6 项只读共享开关（目标/步数/运动/睡眠/体重/饮食，默认全关）、**温和共同挑战**、互相鼓励（经微信内容安全校验）
  - **温和成就徽章系统（无排名）**：基于已有记录自动点亮个人与双人徽章（初见好习惯、连续记录 7 天、累计运动 10 次、饮水达标 7 天、规律作息 7 天、双人共同运动、彼此陪伴 7 天）
  - 数据主权：JSON / CSV 导出、二次确认永久删除账号与全部云端数据
- **v1.0 明确不纳入（降低成本与微信审核风险）**：
  - 不包含血压、尿酸、血脂、血糖等临床体检指标与医疗复查功能
  - 不包含截图 AI 识别、食物拍照与热量/营养素估算
  - 不接入外部大模型（LLM）与腾讯云付费 ASR，**零第三方 API Key 与 AI 调用费用**

## 目录结构

- `miniprogram/` — 原生微信小程序源码（今日 / 趋势 / 中央语音悬浮按钮 / 我们 / 我的，生产构建不打包 `shared/mock/`）
- `cloudfunctions/` — **7 个活跃 CloudBase 云函数**（`auth`, `family`, `healthRecord`, `parseHealthInput`, `statistics`, `report`, `export`；`speechToText` 与 `recognizeImage` 已停用且不参与打包部署）
- `shared/` — 双端共享核心内核（Schema、校验器、纯规则中文自然语言解析、单位与跨日睡眠换算、趋势/办公对比/周报/成就徽章计算、Mock 预览引擎）
- `web-preview/` — 复用 `shared/` 的浏览器交互预览版（Vite + TypeScript + Vanilla CSS）
- `tests/` — Vitest 自动化测试（含纯规则解析、成就系统、CloudBase 事务与权限安全回归测试）
- `docs/` — [PRD.md](./docs/PRD.md) · [ARCHITECTURE.md](./docs/ARCHITECTURE.md) · [DATABASE.md](./docs/DATABASE.md) · [DESIGN.md](./docs/DESIGN.md) · [ROADMAP.md](./docs/ROADMAP.md) · [TESTING.md](./docs/TESTING.md) · [DEPLOYMENT.md](./docs/DEPLOYMENT.md) · [PRIVACY.md](./docs/PRIVACY.md)

## 正式发布月度成本说明

| 成本项 | 说明 | 预估费用 |
| --- | --- | --- |
| 微信个人主体小程序注册 | 个人主体小程序注册（非医疗类生活记录工具） | **¥0**（如需微信认证按微信官方标准另计） |
| 手机键盘语音 + 微信同声传译（可选） | 手机键盘自带语音（微信键盘/搜狗/讯飞）默认兜底，WechatSI 官方插件按需开通 | **¥0 / 月** |
| 自然语言解析 / 趋势 / 周报 / 成就 | 纯规则与确定性统计，零大模型/视觉/腾讯云 ASR 调用 | **¥0 / 月** |
| 微信云开发 CloudBase（7 个云函数 + 8 个集合） | 双人家庭每日约 20~40 次读写，个人基础套餐或按量计费 | **¥0 ~ ¥19.9 / 月** |
| **合计（长期运行）** | **2 位长期用户，零外部密钥维护** | **约 ¥0 ~ ¥19.9 / 月** |

## 快速开始

```bash
npm install
npm run build:shared   # 同步 shared/（不含 mock）至小程序并打包 7 个活跃云函数 index.js
npm run typecheck      # TypeScript 严格检查
npm test               # 运行全部自动化测试
npm run preview:web    # 启动浏览器交互预览版 (http://localhost:4173)
```

导入微信开发者工具、开通「微信同声传译」插件、配置 CloudBase 部署与隐私指引详见 [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) 与 [docs/PRIVACY.md](./docs/PRIVACY.md)。
