# 两人好（Health Duo）— 测试策略与验证结果（TESTING）

## 1. 自动化测试与构建检查结果

| 检查命令 | 结果 | 详情 |
| --- | --- | --- |
| `npm run build:shared` | PASS | 同步 `shared/` → `miniprogram/shared/`，并通过 `esbuild` 成功打包全部 9 个云函数 `index.js` |
| `npm run typecheck` | PASS | `tsc --noEmit` 严格模式退出码 `0` |
| `npm test` | PASS | Vitest **9 个测试文件，34/34 用例通过** |
| `npm run build:web` | PASS | Vite 生产构建通过 |
| `npm run init:db` | PASS | 校验输出 10 个 CloudBase 集合与索引定义 |

## 2. 22 项核心测试覆盖矩阵

| # | 测试场景 | 对应测试文件 | 状态 |
| --- | --- | --- | --- |
| 1 | 中文数字解析（九十六点三、八千三百、两升、十二点半等） | `tests/parser/chineseNumber.test.ts` | PASS |
| 2 | 公斤与斤转换（192斤 → 96kg） | `tests/parser/unitAndDate.test.ts` | PASS |
| 3 | 毫升与升转换（两升 → 2000ml） | `tests/parser/unitAndDate.test.ts` | PASS |
| 4 | 小时和分钟转换（一个半小时 → 90min） | `tests/parser/unitAndDate.test.ts` | PASS |
| 5 | 跨日睡眠与卧床时长标注 | `tests/parser/sleepAndUtterances.test.ts` | PASS |
| 6 | 相对日期解析（Asia/Shanghai 时区：今天/昨天/昨晚） | `tests/parser/unitAndDate.test.ts` | PASS |
| 7 | 多指标语音提取与多条运动/三餐自动拆分 | `tests/parser/sleepAndUtterances.test.ts` | PASS |
| 8 | 饮水增量记录 vs 当日累计值对齐 | `tests/services/recordLifecycle.test.ts` | PASS |
| 9 | 重复提交与幂等键去重 | `tests/services/recordLifecycle.test.ts` | PASS |
| 10 | 数据修改（前后 diff）与撤销 | `tests/services/recordLifecycle.test.ts` | PASS |
| 11 | BMI 计算与健康区间 | `tests/calculations/statsAndTrends.test.ts` | PASS |
| 12 | 7日移动平均体重 | `tests/calculations/statsAndTrends.test.ts` | PASS |
| 13 | 缺失数据处理（绝不视为 0，未戴手表排除） | `tests/calculations/statsAndTrends.test.ts` | PASS |
| 14 | 历史截图导入与指纹防重 | `tests/image/imageRecognition.test.ts` | PASS |
| 15 | 年度平均值 / 7日平均误识别防护与热量目标拆分 | `tests/image/imageRecognition.test.ts` | PASS |
| 16 | 双人用户之间严格数据隔离（禁止指定他人 ownerId） | `tests/family/familyAndPrivacy.test.ts` | PASS |
| 17 | 伴侣 7 项字段级共享权限只读投影 | `tests/family/familyAndPrivacy.test.ts` | PASS |
| 18 | 家庭解绑后即时撤销共享权限 & 邀请码一次性过期 | `tests/family/familyAndPrivacy.test.ts` | PASS |
| 19 | 无网络离线队列与恢复后同步 | `tests/resilience/edgeCases.test.ts` | PASS |
| 20 | 语音权限被拒绝优雅降级文字输入（`CloudAsrSpeechProvider` 单测） | `tests/resilience/edgeCases.test.ts` | PASS |
| 21 | AI 接口失败 / 关闭 / 超配额时无缝回退规则解析 | `tests/resilience/edgeCases.test.ts` | PASS |
| 22 | 数据导出（JSON/CSV）、导入与永久删除 | `tests/resilience/edgeCases.test.ts` | PASS |

## 3. 合成测试数据

- 全部测试数据均由 `shared/mock/seed90Days.ts` 程序化生成（林深 & 苏晴连续 90 天模拟记录，含缺失日、4 天未佩戴设备日与两期合成体检值），**不包含任何真实个人体检数据**。

## 4. 环境验证边界声明（重要）

- **已完成（本机 Linux + 浏览器预览）**：Vitest 34 项单元测试、`esbuild` 云函数打包校验、`tsc --noEmit` 严格检查、`vite build` 生产构建、以及共享业务内核浏览器交互预览版（`http://localhost:4173`）在 `430×932`（浅色）与 `375×667`（深色）双视口下的完整交互验证与截图审查（涵盖 0 JS 错误与 0 404 资源错误、喝水+撤销、双运动拆解保存、越权拦截、趋势/办公对比/周报、「我们」双人共同指标与隐私遮蔽、深色主题滚动条、Apple Fitness 截图防误识）。
- **待微信真机/开发者工具验证**：AppID 绑定、CloudBase 线上云环境部署、`WechatSI` 插件真机流式语音、`wx.getRecorderManager` 真机麦克风授权弹窗、`wx.requestSubscribeMessage` 订阅消息弹窗、真机顶部胶囊与灵动岛适配。
