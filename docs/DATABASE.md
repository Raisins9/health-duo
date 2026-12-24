# 两人好（Health Duo）— 数据库设计（DATABASE — v1.0 最基本版）

使用微信云数据库 CloudBase 文档型数据库，通过 `scripts/init-cloudbase-db.mjs` 生成 **8 个 MVP 集合**与索引初始化清单（已移除截图指纹表 `import_fingerprints` 与 AI 配额表 `ai_usage`）。

## 1. 集合总览（全部 `ADMINONLY`）

| 集合名 | 用途 | 主键 / 唯一索引 | 安全规则 |
| --- | --- | --- | --- |
| `users` | 用户档案、目标、6 项共享权限矩阵、当前 `familyId` | `_id = usr_<hash>`、`openId` 唯一 | `ADMINONLY`（仅云函数读写） |
| `families` | 夫妻家庭空间（最多 2 人）、共同挑战 | `_id`、`memberIds` | `ADMINONLY` |
| `family_invites` | 15 分钟一次性 6 位邀请码 | `_id = code`、`code` 唯一、`expiresAt` | `ADMINONLY` |
| `health_records` | 日常习惯记录（软删/版本/幂等键） | `_id = ${publicId}_${idemKey}`、`(ownerId, idempotencyKey)` 唯一、`(ownerId, localDate, metricType)` | `ADMINONLY` |
| `encouragements` | 夫妻相互鼓励消息（过 `msgSecCheck`） | `(familyId, createdAt)` | `ADMINONLY` |
| `stats_cache` | 按用户 + `dataVersion` 缓存的趋势/办公对比结果 | `_id = ${publicId}_${hash(cacheKey)}`、`(ownerId, cacheKey)` 唯一 | `ADMINONLY` |
| `reminders` | 温和习惯与周报回顾待办提醒 | `(ownerId, dueDate)` | `ADMINONLY` |
| `audit_logs` | 脱敏操作审计日志 | `(ownerId, createdAt)` | `ADMINONLY` |

## 2. 事务与隐私隔离原则

- 严格遵守真实 CloudBase 事务约束：所有 `db.runTransaction()` 内部**仅使用 `tx.collection(name).doc(id)` 与 `add()`**，严禁在事务内调用 `.where()`。
- 服务端永远以 `wxContext.OPENID` 强制隔离数据，对外响应全部使用 `derivePublicUserId(OPENID)`（`usr_<hash>`），绝不向客户端返回原始 `OPENID`。
- 家庭绑定在事务内原子校验邀请码未过期未使用、目标家庭人数 `< 2`、且双方均未绑定其他家庭；解绑与删号均自动清除 `families` 并立即将双方 6 项共享权限归零。
