/**
 * 云数据库集合与索引初始化清单生成脚本（最基本版 v1.0 MVP：8 个集合，零 AI/截图表）
 * 运行方式：npm run init:db
 * 可将输出的集合与索引配置导入微信云开发 CloudBase 控制台或配合 tcb-cli 执行。
 */
const DB_SCHEMA_INIT = {
  version: '1.0.0-mvp',
  collections: [
    {
      name: 'users',
      acl: 'ADMINONLY',
      description: '用户档案、个人目标与 6 项伴侣共享权限矩阵',
      indexes: [
        { name: 'idx_openId_unique', keys: [{ name: 'openId', direction: '1' }], unique: true },
      ],
    },
    {
      name: 'families',
      acl: 'ADMINONLY',
      description: '夫妻家庭空间（最多 2 人）与温和共同挑战',
      indexes: [
        { name: 'idx_memberIds', keys: [{ name: 'memberIds', direction: '1' }], unique: false },
      ],
    },
    {
      name: 'family_invites',
      acl: 'ADMINONLY',
      description: '15 分钟有效期的一次性邀请码',
      indexes: [
        { name: 'idx_code_unique', keys: [{ name: 'code', direction: '1' }], unique: true },
        { name: 'idx_expiresAt', keys: [{ name: 'expiresAt', direction: '1' }], unique: false },
      ],
    },
    {
      name: 'health_records',
      acl: 'ADMINONLY',
      description: '日常健康习惯记录（所有读写均经云函数按 wxContext.OPENID 强隔离）',
      indexes: [
        {
          name: 'idx_owner_idem_unique',
          keys: [
            { name: 'ownerId', direction: '1' },
            { name: 'idempotencyKey', direction: '1' },
          ],
          unique: true,
        },
        {
          name: 'idx_owner_date_type',
          keys: [
            { name: 'ownerId', direction: '1' },
            { name: 'localDate', direction: '-1' },
            { name: 'metricType', direction: '1' },
          ],
          unique: false,
        },
      ],
    },
    {
      name: 'encouragements',
      acl: 'ADMINONLY',
      description: '夫妻相互鼓励消息（经微信 msgSecCheck 内容安全校验）',
      indexes: [
        {
          name: 'idx_family_created',
          keys: [
            { name: 'familyId', direction: '1' },
            { name: 'createdAt', direction: '-1' },
          ],
          unique: false,
        },
      ],
    },
    {
      name: 'stats_cache',
      acl: 'ADMINONLY',
      description: '统计与趋势缓存（按 ownerId + dataVersion 失效）',
      indexes: [
        {
          name: 'idx_owner_cache_unique',
          keys: [
            { name: 'ownerId', direction: '1' },
            { name: 'cacheKey', direction: '1' },
          ],
          unique: true,
        },
      ],
    },
    {
      name: 'reminders',
      acl: 'ADMINONLY',
      description: '温和习惯提醒与小程序内待办',
      indexes: [
        {
          name: 'idx_owner_due',
          keys: [
            { name: 'ownerId', direction: '1' },
            { name: 'dueDate', direction: '1' },
          ],
          unique: false,
        },
      ],
    },
    {
      name: 'audit_logs',
      acl: 'ADMINONLY',
      description: '脱敏操作审计日志（严禁写入健康明文与密钥）',
      indexes: [
        {
          name: 'idx_owner_time',
          keys: [
            { name: 'ownerId', direction: '1' },
            { name: 'createdAt', direction: '-1' },
          ],
          unique: false,
        },
      ],
    },
  ],
};

console.log(JSON.stringify(DB_SCHEMA_INIT, null, 2));
console.error(`\n[init-db] Ready: ${DB_SCHEMA_INIT.collections.length} MVP collections defined (ACL: ADMINONLY via Cloud Functions).`);
