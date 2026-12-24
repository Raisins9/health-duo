# 两人好（Health Duo）— 路线图与正式发布状态（ROADMAP）

## v1.0 最基本版（正式发布范围 — 当前分支目标）

### 已完成源码改动（含全部 P0 安全与上线修复）
- [x] **小程序真实接入 CloudBase**：`apiClient` 全异步调用 7 个活跃云函数，4 个页面不再直连 Mock；`scripts/sync-shared.mjs` 默认不将 `shared/mock/` 打包进小程序生产包
- [x] **CloudBase 事务与数据安全加固**：修正 `wx-server-sdk.d.ts` 事务类型，全面消除 `db.runTransaction` 内 `.where()` 调用；全部云函数响应脱敏，绝不返回原始 `OPENID`
- [x] **零成本语音输入体验优化**：首页新增醒目“一句话快速记录”输入框（引导直接用微信键盘/搜狗/讯飞自带语音输入，带 3 条可点示例与内联确认卡片），保留微信免费 `WechatSI` 按住说话为可选增强，未开通插件时不报错
- [x] **范围裁剪为非医疗最基本版**：移除血压/尿酸/血脂等体检指标与医疗文案；停用并移出 `recognizeImage` 截图 AI 识别、食物拍照与热量估算；`parseHealthInput` 改为纯规则引擎并移除大模型与 AI 授权复杂度（停用 `speechToText` 腾讯云 ASR）
- [x] **解析可靠性修复**：修复“昨晚十一点/十点半”跨日睡眠误算与历史睡眠日期归属，修复“中午”误判午餐，补齐类型校验防绕过
- [x] **家庭空间与共同挑战**：2 人上限、单家庭约束、6 项权限白名单、`getPartnerSnapshot` 只读投影、绑定时初始化温和共同挑战、鼓励/昵称接入微信 `msgSecCheck`
- [x] **新增无排名成就徽章系统**：基于已有记录计算 5 项个人徽章（初见好习惯、连续记录 7 天、累计运动 10 次、饮水达标 7 天、规律作息 7 天）与 2 项双人陪伴徽章（双人共同运动、彼此陪伴 7 天），在「我们」与「我的」展示
- [x] **合规与数据主权**：`__usePrivacyCheck__: true` + `<privacy-popup>` 官方隐私授权流程、`wx.openPrivacyContract` 入口、JSON/CSV 导出、`export.deleteAll` 完整级联删号与自动解绑
- [x] **回归测试补齐**：新增成就系统单测与严格模拟 CloudBase 事务约束的云函数回归测试

### 正式提审前待用户本地与控制台操作
- [ ] 本地运行 `npm run build:shared && npm run typecheck && npm test` 同步 `miniprogram/shared/` 与 7 个云函数 `index.js`
- [ ] 配置真实微信小程序 AppID、CloudBase `envId`、8 个 `ADMINONLY` 数据库集合与索引
- [ ] 在微信公众平台开通「微信同声传译」插件（可选，不开通亦可纯文字使用）并配置《用户隐私保护指引》
- [ ] 上传部署 7 个云函数（`auth`、`family` 需开通 `security.msgSecCheck` 云调用权限）并完成真机回归测试后提交微信审核

## 后续可选演进（v1.1+，按实际需要再评估）
- 确认卡片逐字段编辑、历史记录手动补录表单与目标可视化编辑页面
- 常见食物名称快捷标签（仍不做医疗建议）
- iOS 快捷指令 JSON 定时同步 Apple 步数/睡眠数据
