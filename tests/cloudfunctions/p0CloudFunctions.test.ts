import { beforeEach, describe, expect, it, vi } from 'vitest';
import { derivePublicUserId } from '@shared/utils/idempotency';
import { parseHealthInputRuleBased } from '@shared/parser/ruleParser';

/**
 * Strict in-memory CloudBase mock enforcing real wx-server-sdk transaction constraints:
 * - tx.collection() ONLY exposes doc() and add() — NO .where()!
 * - doc(id).get() throws DOCUMENT_NOT_FOUND when a document does not exist.
 */
const mockState = vi.hoisted(() => {
  let currentOpenId = 'openid_alice';
  let autoIdSeq = 1;
  const collections = new Map<string, Map<string, Record<string, any>>>();
  const msgSecCheckSpy = vi.fn(async (params: { content: string }) => {
    if (params.content.includes('违禁词')) {
      return { errCode: 0, result: { suggest: 'risky' as const, label: 20001 } };
    }
    return { errCode: 0, result: { suggest: 'pass' as const, label: 100 } };
  });

  function getCol(name: string): Map<string, Record<string, any>> {
    let m = collections.get(name);
    if (!m) {
      m = new Map();
      collections.set(name, m);
    }
    return m;
  }

  function matchCondition(val: any, cond: any): boolean {
    if (cond && typeof cond === 'object' && cond.__op) {
      if (cond.__op === 'gte') return val >= cond.val;
      if (cond.__op === 'lte') return val <= cond.val;
      if (cond.__op === 'gt') return val > cond.val;
      if (cond.__op === 'lt') return val < cond.val;
      if (cond.__op === 'neq') return val !== cond.val;
      if (cond.__op === 'in') return Array.isArray(cond.val) && cond.val.includes(val);
      if (cond.__op === 'and') return cond.exprs.every((e: any) => matchCondition(val, e));
    }
    if (Array.isArray(val) && !Array.isArray(cond)) {
      return val.includes(cond);
    }
    return val === cond;
  }

  function matchesQuery(doc: Record<string, any>, query: Record<string, unknown>): boolean {
    for (const [k, cond] of Object.entries(query)) {
      if (!matchCondition(doc[k], cond)) return false;
    }
    return true;
  }

  function applyUpdate(doc: Record<string, any>, data: Record<string, unknown>) {
    for (const [k, v] of Object.entries(data)) {
      if (v && typeof v === 'object' && (v as any).__cmd === 'inc') {
        doc[k] = (typeof doc[k] === 'number' ? doc[k] : 0) + (v as any).n;
      } else if (v && typeof v === 'object' && (v as any).__cmd === 'addToSet') {
        const arr = Array.isArray(doc[k]) ? [...doc[k]] : [];
        if (!arr.includes((v as any).val)) arr.push((v as any).val);
        doc[k] = arr;
      } else {
        doc[k] = structuredClone(v);
      }
    }
  }

  function makeDocHandle(colName: string, id: string) {
    return {
      async get() {
        const doc = getCol(colName).get(id);
        if (!doc) {
          const err: any = new Error(`document with _id ${id} does not exist`);
          err.errCode = -502005;
          throw err;
        }
        return { data: structuredClone(doc) };
      },
      async set({ data }: { data: Record<string, unknown> }) {
        const stored = { ...structuredClone(data), _id: id };
        getCol(colName).set(id, stored);
        return { _id: id, stats: { created: 1 } };
      },
      async update({ data }: { data: Record<string, unknown> }) {
        const col = getCol(colName);
        const existing = col.get(id);
        if (!existing) return { stats: { updated: 0 } };
        applyUpdate(existing, data);
        return { stats: { updated: 1 } };
      },
      async remove() {
        const existed = getCol(colName).delete(id);
        return { stats: { removed: existed ? 1 : 0 } };
      },
    };
  }

  function makeQueryHandle(colName: string, query: Record<string, unknown>) {
    let limitN: number | null = null;
    let skipN = 0;
    let orderField: string | null = null;
    let orderDir: 'asc' | 'desc' = 'asc';

    const handle = {
      limit(n: number) {
        limitN = n;
        return handle;
      },
      skip(n: number) {
        skipN = n;
        return handle;
      },
      orderBy(field: string, dir: 'asc' | 'desc') {
        orderField = field;
        orderDir = dir;
        return handle;
      },
      async get() {
        let rows = [...getCol(colName).values()].filter((d) => matchesQuery(d, query));
        if (orderField) {
          rows.sort((a, b) => {
            const cmp = String(a[orderField!] ?? '').localeCompare(String(b[orderField!] ?? ''));
            return orderDir === 'desc' ? -cmp : cmp;
          });
        }
        if (skipN > 0) rows = rows.slice(skipN);
        if (limitN !== null) rows = rows.slice(0, limitN);
        return { data: rows.map((r) => structuredClone(r)) };
      },
      async update({ data }: { data: Record<string, unknown> }) {
        let updated = 0;
        for (const doc of getCol(colName).values()) {
          if (matchesQuery(doc, query)) {
            applyUpdate(doc, data);
            updated++;
          }
        }
        return { stats: { updated } };
      },
      async remove() {
        const col = getCol(colName);
        let removed = 0;
        for (const [id, doc] of [...col.entries()]) {
          if (matchesQuery(doc, query)) {
            col.delete(id);
            removed++;
          }
        }
        return { stats: { removed } };
      },
      async count() {
        const total = [...getCol(colName).values()].filter((d) => matchesQuery(d, query)).length;
        return { total };
      },
    };
    return handle;
  }

  const command = {
    inc: (n: number) => ({ __cmd: 'inc', n }),
    addToSet: (val: unknown) => ({ __cmd: 'addToSet', val }),
    gte: (val: unknown) => ({ __op: 'gte', val }),
    lte: (val: unknown) => ({ __op: 'lte', val }),
    gt: (val: unknown) => ({ __op: 'gt', val }),
    lt: (val: unknown) => ({ __op: 'lt', val }),
    in: (val: unknown[]) => ({ __op: 'in', val }),
    neq: (val: unknown) => ({ __op: 'neq', val }),
    and: (...exprs: unknown[]) => ({ __op: 'and', exprs }),
  };

  const database = {
    command,
    collection(colName: string) {
      return {
        doc: (id: string) => makeDocHandle(colName, id),
        where: (query: Record<string, unknown>) => makeQueryHandle(colName, query),
        async add({ data }: { data: Record<string, unknown> }) {
          const id = `${colName}_${autoIdSeq++}`;
          getCol(colName).set(id, { ...structuredClone(data), _id: id });
          return { _id: id };
        },
      };
    },
    async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
      const tx = {
        collection(colName: string) {
          return {
            doc: (id: string) => makeDocHandle(colName, id),
            async add({ data }: { data: Record<string, unknown> }) {
              const id = `${colName}_${autoIdSeq++}`;
              getCol(colName).set(id, { ...structuredClone(data), _id: id });
              return { _id: id };
            },
          };
        },
        async rollback(reason?: unknown): Promise<never> {
          throw new Error(`rollback: ${String(reason)}`);
        },
      };
      return fn(tx);
    },
  };

  return {
    reset() {
      collections.clear();
      autoIdSeq = 1;
      currentOpenId = 'openid_alice';
      msgSecCheckSpy.mockClear();
    },
    setOpenId(id: string) {
      currentOpenId = id;
    },
    getOpenId() {
      return currentOpenId;
    },
    getCol,
    database,
    msgSecCheckSpy,
  };
});

vi.mock('wx-server-sdk', () => ({
  default: {
    DYNAMIC_CURRENT_ENV: Symbol('DYNAMIC_CURRENT_ENV'),
    init: vi.fn(),
    getWXContext: () => ({ OPENID: mockState.getOpenId() }),
    database: () => mockState.database,
    openapi: {
      security: {
        msgSecCheck: (params: { content: string }) => mockState.msgSecCheckSpy(params),
      },
    },
  },
}));

import { main as authMain } from '../../cloudfunctions/auth/src/index';
import { main as familyMain } from '../../cloudfunctions/family/src/index';
import { main as healthRecordMain } from '../../cloudfunctions/healthRecord/src/index';
import { main as parseHealthInputMain } from '../../cloudfunctions/parseHealthInput/src/index';
import { main as reportMain } from '../../cloudfunctions/report/src/index';
import { main as exportMain } from '../../cloudfunctions/export/src/index';

describe('MVP CloudBase cloud functions P0 security, transaction, rule-only parser, achievements & deletion suite', () => {
  beforeEach(() => {
    mockState.reset();
  });

  it('auth hides raw OPENID, omits AI quota fields, validates goals/tz, and checks nickname security', async () => {
    mockState.setOpenId('openid_alice');
    const created: any = await authMain({ action: 'getProfile' });
    expect(created.ok).toBe(true);
    expect(created.user?.userId).toBe(derivePublicUserId('openid_alice'));
    expect(created.user?.userId).not.toBe('openid_alice');
    expect(created.user?.openId).toBeUndefined();
    expect(created.user?.aiEnabled).toBeUndefined();
    expect(Object.keys(created.user?.sharePermissions ?? {})).toHaveLength(6);

    const badNick: any = await authMain({ action: 'updateProfile', patch: { nickname: '含违禁词昵称' } });
    expect(badNick.ok).toBe(false);
    expect(mockState.msgSecCheckSpy).toHaveBeenCalled();

    const badTz: any = await authMain({ action: 'updateProfile', patch: { timezone: 'Mars/Olympus' } });
    expect(badTz.ok).toBe(false);

    const badGoal: any = await authMain({ action: 'updateProfile', patch: { goals: { dailySteps: -100 } as any } });
    expect(badGoal.ok).toBe(false);

    // Valid profile + goals update persists nickname, heightCm, and all 4 MVP daily targets
    const okUpdate: any = await authMain({
      action: 'updateProfile',
      patch: {
        nickname: '小绿',
        heightCm: 176.5,
        goals: {
          stageWeightTargetKg: 78.5,
          dailySteps: 9000,
          dailyWaterMl: 2200,
          dailySleepMinutes: 480,
        } as any,
      },
    });
    expect(okUpdate.ok).toBe(true);
    expect(okUpdate.user?.nickname).toBe('小绿');
    expect(okUpdate.user?.heightCm).toBe(176.5);
    expect(okUpdate.user?.goals?.stageWeightTargetKg).toBe(78.5);
    expect(okUpdate.user?.goals?.dailySteps).toBe(9000);
    expect(okUpdate.user?.goals?.dailyWaterMl).toBe(2200);
    expect(okUpdate.user?.goals?.dailySleepMinutes).toBe(480);
  });

  it('healthRecord commit/idempotency/modify_last/delete/undo & parseHealthInput pure rule engine work without .where() in transactions', async () => {
    mockState.setOpenId('openid_alice');
    await authMain({ action: 'getProfile' });

    const parseRes: any = await parseHealthInputMain({ text: '今天体重九十六点三公斤' });
    expect(parseRes.ok).toBe(true);
    expect(parseRes.result?.engine).toBe('rule');
    expect(parseRes.result?.candidates).toHaveLength(1);

    const first: any = await healthRecordMain({ action: 'commit', candidates: parseRes.result.candidates });
    expect(first.ok).toBe(true);
    expect(first.savedIds).toHaveLength(1);

    const dup: any = await healthRecordMain({ action: 'commit', candidates: parseRes.result.candidates });
    expect(dup.savedIds).toHaveLength(0);
    expect(dup.duplicateSkipped).toBe(1);

    const listRes: any = await healthRecordMain({ action: 'list' });
    expect(listRes.ok).toBe(true);
    expect(listRes.records?.[0].ownerId).toBe(derivePublicUserId('openid_alice'));

    const modParse: any = await parseHealthInputMain({ text: '体重刚刚说错了，是95.8' });
    expect(modParse.result?.intent).toBe('modify_last');
    const modRes: any = await healthRecordMain({ action: 'commit', candidates: modParse.result.candidates });
    expect(modRes.ok).toBe(true);

    const undoRes: any = await healthRecordMain({ action: 'undo' });
    expect(undoRes.ok).toBe(true);
    expect(undoRes.undone).toBe(true);

    // Direct record update validates range, runs inside strict transaction, and supports undo
    const invalidUpd: any = await healthRecordMain({
      action: 'update',
      recordId: first.savedIds[0],
      value: 5, // out of physiological weight range
      displayValue: '5 kg',
    });
    expect(invalidUpd.ok).toBe(false);

    const validUpd: any = await healthRecordMain({
      action: 'update',
      recordId: first.savedIds[0],
      value: 95.1,
      displayValue: '95.1 kg',
    });
    expect(validUpd.ok).toBe(true);
    expect(validUpd.record?.value).toBe(95.1);

    // Cross-user update must be blocked
    mockState.setOpenId('openid_bob');
    const crossUpd: any = await healthRecordMain({
      action: 'update',
      recordId: first.savedIds[0],
      value: 60,
      displayValue: '60 kg',
    });
    expect(crossUpd.ok).toBe(false);

    mockState.setOpenId('openid_alice');
    const weekly: any = await reportMain({});
    expect(weekly.ok).toBe(true);
    expect(weekly.report).toBeDefined();

    const delRes: any = await healthRecordMain({ action: 'delete', recordId: first.savedIds[0] });
    expect(delRes.ok).toBe(true);
  });

  it('family enforces 2-member cap, single-family constraint, 6-key whitelist, default challenges, partner projection, achievements, and msgSecCheck', async () => {
    for (const uid of ['openid_alice', 'openid_bob', 'openid_charlie']) {
      mockState.setOpenId(uid);
      await authMain({ action: 'getProfile' });
    }

    mockState.setOpenId('openid_alice');
    const inv1: any = await familyMain({ action: 'createInvite' });
    const inv2: any = await familyMain({ action: 'createInvite' });
    expect(inv1.ok).toBe(true);

    mockState.setOpenId('openid_bob');
    const acc: any = await familyMain({ action: 'acceptInvite', code: inv1.code });
    expect(acc.ok).toBe(true);
    expect(acc.family?.challenges?.length).toBeGreaterThan(0);
    expect(acc.family?.memberIds).not.toContain('openid_alice');

    // Charlie cannot use pre-generated inv2 to become a 3rd member
    mockState.setOpenId('openid_charlie');
    const thirdJoin: any = await familyMain({ action: 'acceptInvite', code: inv2.code });
    expect(thirdJoin.ok).toBe(false);

    // Charlie creates another family; Bob cannot join (single-family constraint)
    const charlieInv: any = await familyMain({ action: 'createInvite' });
    mockState.setOpenId('openid_bob');
    const crossJoin: any = await familyMain({ action: 'acceptInvite', code: charlieInv.code });
    expect(crossJoin.ok).toBe(false);

    // Bob commits records & enables steps + exercise (unknown/labs keys ignored by 6-key whitelist)
    await healthRecordMain({
      action: 'commit',
      candidates: parseHealthInputRuleBased('今天体重70公斤，走了8500步，散步30分钟').candidates,
    });
    const permRes: any = await familyMain({
      action: 'updatePermissions',
      permissions: { steps: true, exercise: true, labs: true, injected: true } as any,
    });
    expect(permRes.sharePermissions.labs).toBeUndefined();
    expect(permRes.sharePermissions.injected).toBeUndefined();
    expect(permRes.sharePermissions.steps).toBe(true);

    mockState.setOpenId('openid_alice');
    const snapRes: any = await familyMain({ action: 'getPartnerSnapshot' });
    expect(snapRes.partner?.steps).toBe(8500);
    expect(snapRes.partner?.weightKg).toBeNull();
    expect(snapRes.partner?.userId).toBe(derivePublicUserId('openid_bob'));

    // Achievements endpoint works and includes personal + couple badges without ranking
    await healthRecordMain({
      action: 'commit',
      candidates: parseHealthInputRuleBased('今天散步25分钟').candidates,
    });
    const achRes: any = await familyMain({ action: 'getAchievements' });
    expect(achRes.ok).toBe(true);
    expect(achRes.achievements?.personal?.find((b: any) => b.id === 'first_record')?.unlocked).toBe(true);
    expect(achRes.achievements?.couple?.find((b: any) => b.id === 'couple_same_day_workout')?.current).toBe(1);

    // Encouragement content security check
    const riskyEnc: any = await familyMain({ action: 'sendEncouragement', text: '包含违禁词的鼓励' });
    expect(riskyEnc.ok).toBe(false);
    const okEnc: any = await familyMain({ action: 'sendEncouragement', text: '晚饭后一起散步呀' });
    expect(okEnc.ok).toBe(true);

    // Unbind revokes permissions
    const unbindRes: any = await familyMain({ action: 'unbind' });
    expect(unbindRes.ok).toBe(true);
    const snapAfter: any = await familyMain({ action: 'getPartnerSnapshot' });
    expect(snapAfter.partner).toBeNull();
  });

  it('export.deleteAll cascades all 8 MVP collections and unbinds family without harming partner records', async () => {
    mockState.setOpenId('openid_alice');
    await authMain({ action: 'getProfile' });
    mockState.setOpenId('openid_bob');
    await authMain({ action: 'getProfile' });

    mockState.setOpenId('openid_alice');
    const inv: any = await familyMain({ action: 'createInvite' });
    mockState.setOpenId('openid_bob');
    await familyMain({ action: 'acceptInvite', code: inv.code });
    await familyMain({ action: 'updatePermissions', permissions: { steps: true } });
    await healthRecordMain({
      action: 'commit',
      candidates: parseHealthInputRuleBased('今天走了6000步').candidates,
    });

    mockState.setOpenId('openid_alice');
    await healthRecordMain({
      action: 'commit',
      candidates: parseHealthInputRuleBased('今天体重80公斤').candidates,
    });
    await familyMain({ action: 'sendEncouragement', text: '一起加油' });

    const del: any = await exportMain({ action: 'deleteAll' });
    expect(del.ok).toBe(true);
    expect(del.deleted).toBe(true);
    expect(del.unboundFamily).toBe(true);

    expect(mockState.getCol('users').has(derivePublicUserId('openid_alice'))).toBe(false);
    expect(mockState.getCol('families').size).toBe(0);
    expect(mockState.getCol('encouragements').size).toBe(0);

    mockState.setOpenId('openid_bob');
    const bobList: any = await healthRecordMain({ action: 'list' });
    expect(bobList.records).toHaveLength(1);
    const bobAuth: any = await authMain({ action: 'getProfile' });
    expect(bobAuth.user?.sharePermissions.steps).toBe(false);
  });
});
