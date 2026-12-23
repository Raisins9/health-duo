# 两人好（Health Duo）— 数据库设计（DATABASE）

使用微信云数据库 CloudBase 文档型数据库（兼容 MongoDB 查询语义）。通过 `scripts/init-cloudbase-db.mjs` 生成集合与索引初始化清单。

## 1. 集合总览

| 集合名 | 用途 | 主键 / 唯一索引 | 安全规则 |
| --- | --- | --- | --- |
| `users` | 用户档案、目标、AI 授权开关、共享权限矩阵、时区 | `_id`（由服务端绑定 `openId`） | 仅云函数读写；客户端禁止直接改写他人文档 |
| `families` | 夫妻家庭空间、成员 ID、共同挑战、创建时间 | `_id`、`memberIds` | 仅成员可读、云函数强鉴权写 |
| `family_invites` | 一次性邀请码（有效期 15 分钟） | `code` 唯一索引、`expiresAt` | 仅云函数读写 |
| `health_records` | 全量健康指标记录（含软删/版本/幂等键） | `(ownerId, idempotencyKey)` 唯一、`(ownerId, localDate, metricType)` | 严格按 `ownerId === wxContext.OPENID` 隔离 |
| `encouragements` | 夫妻相互鼓励消息 | `(familyId, createdAt)` | 仅家庭双方可读 |
| `import_fingerprints` | 截图与导入文件指纹去重表 | `(ownerId, fingerprint)` 唯一 | 仅云函数读写 |
| `ai_usage` | 每人每月 AI 调用配额与限流计数 | `(ownerId, monthKey)` 唯一 | 仅云函数读写 |
| `stats_cache` | 按用户 + 版本号缓存的趋势/周报统计结果 | `(ownerId, cacheKey)` 唯一 | 仅云函数读写 |
| `reminders` | 体检复查提醒与小程序内温和待办 | `(ownerId, dueDate)` | 仅本人读写 |
| `audit_logs` | 关键操作审计（脱敏，绝不记录真实指标明文与密钥） | `(ownerId, createdAt)` | 仅云函数写入 |

## 2. 核心记录结构（`health_records`）

每条记录均包含规范要求的全部审计与溯源字段：

```json
{
  "recordId": "rec_20261223_xxx",
  "ownerId": "user_openid_or_mock_id",
  "metricType": "weight",
  "category": "body",
  "value": 96.3,
  "unit": "kg",
  "displayValue": "96.3 kg",
  "occurredAt": "2026-12-23T08:15:00+08:00",
  "localDate": "2026-12-23",
  "timezone": "Asia/Shanghai",
  "source": "voice_rule",
  "confidence": 0.96,
  "idempotencyKey": "sha256_or_deterministic_key",
  "entryMode": "point",
  "meta": {
    "note": "空腹",
    "measurementSource": "家用体脂秤"
  },
  "deleted": false,
  "version": 1,
  "createdAt": "2026-12-23T08:15:02+08:00",
  "updatedAt": "2026-12-23T08:15:02+08:00"
}
```

### 字段语义说明
- `entryMode`:
  - `point`: 时点值（如体重、血压、尿酸、饮食、单次运动）
  - `incremental`: 增量事件（如“又喝了500ml水”、“喝水+250ml”）
  - `cumulative`: 当日累计对齐值（如“今天总共喝了两升水”）
  - `flag`: 状态标记（如 `device_worn = false`、`work_mode = wfh`）
- `source`: `manual` | `quick_action` | `voice_rule` | `voice_llm` | `text_rule` | `text_llm` | `image_ocr` | `import_csv` | `import_json` | `shortcut`
- **禁止**客户端直接传入任意 `ownerId`：云函数永远使用 `wxContext.OPENID` 覆盖，若检测到自然语言或请求体企图修改伴侣数据，直接拒绝并记录脱敏警告。

## 3. 事务与并发安全

- 饮水混合记录（`cumulative` + `incremental`）、修改上次记录（`modify_last`）与撤销（`undo`）均在云函数内通过 `db.runTransaction()` 完成，原子递增 `version` 并失效对应 `stats_cache`。
- 家庭绑定在事务内同时校验 `invite.used === false`、`invite.expiresAt > now` 与双方未绑定其他家庭，消费后立即标记 `used = true`。
- 账号删除执行级联清理：物理清除 `health_records`、`reminders`、`import_fingerprints`、`stats_cache`、`ai_usage`，并如已绑定家庭则自动触发解除绑定与撤销共享。

## 4. 缓存失效策略

- `stats_cache` 以 `cacheKey = "${range}:${startDate}:${endDate}:v${userDataVersion}"` 存储；每次写入、修改、撤销或删除记录时递增 `users.dataVersion`，旧缓存自动失效，避免全表高频聚合扫描。
