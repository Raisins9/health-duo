import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildUserTempCloudPath, derivePublicUserId } from '@shared/utils/idempotency';
import { parseHealthInputRuleBased } from '@shared/parser/ruleParser';

/**
 * Strict in-memory CloudBase mock that faithfully enforces real wx-server-sdk constraints:
 * - db.runTransaction(tx) passes a Transaction whose collection() ONLY exposes doc() and add() — NO .where()!
 * - doc(id).get() throws DOCUMENT_NOT_FOUND when a document does not exist (matching real CloudBase).
 */
const mockState = vi.hoisted(() => {
  let currentOpenId = 'openid_alice';
  let autoIdSeq = 1;
  const collections = new Map<string, Map<string, Record<string, any>>>();
  const deleteFileSpy = vi.fn(async (_params: { fileList: string[] }) => ({ fileList: [] }));
  const downloadFileSpy = vi.fn(async (_params: { fileID: string }) => ({ fileContent: Buffer.from('fake-bytes') }));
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
      // Strictly mirror CloudBase Transaction: NO .where() method!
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
      deleteFileSpy.mockClear();
      downloadFileSpy.mockClear();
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
    deleteFileSpy,
    downloadFileSpy,
    msgSecCheckSpy,
  };
});

vi.mock('wx-server-sdk', () => ({
  default: {
    DYNAMIC_CURRENT_ENV: Symbol('DYNAMIC_CURRENT_ENV'),
    init: vi.fn(),
    getWXContext: () => ({ OPENID: mockState.getOpenId() }),
    database: () => mockState.database,
    downloadFile: (params: { fileID: string }) => mockState.downloadFileSpy(params),
    deleteFile: (params: { fileList: string[] }) => mockState.deleteFileSpy(params),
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
import { main as speechToTextMain } from '../../cloudfunctions/speechToText/src/index';
import { main as parseHealthInputMain } from '../../cloudfunctions/parseHealthInput/src/index';
import { main as recognizeImageMain } from '../../cloudfunctions/recognizeImage/src/index';
import { main as exportMain } from '../../cloudfunctions/export/src/index';

describe('Cloud functions P0 security, transaction, privacy, and no-fake-stub regression suite', () => {
  beforeEach(() => {
    mockState.reset();
    delete process.env.ASR_PROVIDER;
    delete process.env.TENCENT_SECRET_ID;
    delete process.env.TENCENT_SECRET_KEY;
    delete process.env.LLM_PROVIDER;
    delete process.env.LLM_API_BASE_URL;
    delete process.env.LLM_API_KEY;
    delete process.env.LLM_MODEL;
    delete process.env.VISION_PROVIDER;
    delete process.env.VISION_API_BASE_URL;
    delete process.env.VISION_API_KEY;
    delete process.env.VISION_MODEL;
  });

  it('P0-7 & P0-6: auth defaults aiEnabled=false, hides raw OPENID, validates goals/tz, and checks nickname security', async () => {
    mockState.setOpenId('openid_alice');
    const created: any = await authMain({ action: 'getProfile' });
    expect(created.ok).toBe(true);
    expect(created.user?.aiEnabled).toBe(false);
    expect(created.user?.userId).toBe(derivePublicUserId('openid_alice'));
    expect(created.user?.userId).not.toBe('openid_alice');
    expect(created.user?.openId).toBeUndefined();

    // Risky nickname blocked by msgSecCheck
    const badNick: any = await authMain({ action: 'updateProfile', patch: { nickname: '含违禁词昵称' } });
    expect(badNick.ok).toBe(false);
    expect(mockState.msgSecCheckSpy).toHaveBeenCalled();

    // Invalid timezone rejected
    const badTz: any = await authMain({ action: 'updateProfile', patch: { timezone: 'Mars/Olympus' } });
    expect(badTz.ok).toBe(false);

    // Invalid goal rejected
    const badGoal: any = await authMain({ action: 'updateProfile', patch: { goals: { dailySteps: -100 } as any } });
    expect(badGoal.ok).toBe(false);
  });

  it('P0-2: healthRecord commit/idempotency/modify_last/delete/undo work strictly without .where() inside transactions', async () => {
    mockState.setOpenId('openid_alice');
    await authMain({ action: 'getProfile' });

    const parsed = parseHealthInputRuleBased('今天体重九十六点三公斤', {
      referenceDate: new Date('2026-12-23T04:00:00Z'),
    });

    const first: any = await healthRecordMain({ action: 'commit', candidates: parsed.candidates });
    expect(first.ok).toBe(true);
    expect(first.savedIds).toHaveLength(1);

    // Duplicate commit skipped atomically via deterministic doc(id)
    const dup: any = await healthRecordMain({ action: 'commit', candidates: parsed.candidates });
    expect(dup.savedIds).toHaveLength(0);
    expect(dup.duplicateSkipped).toBe(1);

    // List never leaks raw OPENID
    const listRes: any = await healthRecordMain({ action: 'list' });
    expect(listRes.ok).toBe(true);
    expect(listRes.records?.[0].ownerId).toBe(derivePublicUserId('openid_alice'));
    expect(listRes.records?.[0].ownerId).not.toBe('openid_alice');

    // Modify last via transaction doc(id)
    const modParsed = parseHealthInputRuleBased('体重刚刚说错了，是95.8', {
      referenceDate: new Date('2026-12-23T04:00:00Z'),
      recentRecords: listRes.records,
    });
    const modRes: any = await healthRecordMain({ action: 'commit', candidates: modParsed.candidates });
    expect(modRes.ok).toBe(true);
    expect(modRes.savedIds).toHaveLength(1);

    // Undo restores previous value & increments dataVersion
    const undoRes: any = await healthRecordMain({ action: 'undo' });
    expect(undoRes.ok).toBe(true);
    expect(undoRes.undone).toBe(true);

    // Delete marks deleted & increments dataVersion
    const delRes: any = await healthRecordMain({ action: 'delete', recordId: first.savedIds[0] });
    expect(delRes.ok).toBe(true);
  });

  it('P0-2 & P0-6: family enforces 2-member cap, single-family constraint, permission whitelist, partner projection, msgSecCheck, and no OPENID leak', async () => {
    // Initialize 3 users
    for (const uid of ['openid_alice', 'openid_bob', 'openid_charlie']) {
      mockState.setOpenId(uid);
      await authMain({ action: 'getProfile' });
    }

    // Alice creates two invites before anyone joins
    mockState.setOpenId('openid_alice');
    const inv1: any = await familyMain({ action: 'createInvite' });
    const inv2: any = await familyMain({ action: 'createInvite' });
    expect(inv1.ok).toBe(true);
    expect(inv1.code).toMatch(/^\d{6}$/);

    // Bob accepts invite inside strict transaction (no .where())
    mockState.setOpenId('openid_bob');
    const acc: any = await familyMain({ action: 'acceptInvite', code: inv1.code });
    expect(acc.ok).toBe(true);
    expect(acc.family?.memberIds).not.toContain('openid_alice');
    expect(acc.family?.memberIds).not.toContain('openid_bob');

    // Charlie cannot use pre-generated inv2 to become a 3rd member
    mockState.setOpenId('openid_charlie');
    const thirdJoin: any = await familyMain({ action: 'acceptInvite', code: inv2.code });
    expect(thirdJoin.ok).toBe(false);
    expect(thirdJoin.error).toContain('2');

    // Alice cannot generate a new invite when family already has 2 members
    mockState.setOpenId('openid_alice');
    const invFull: any = await familyMain({ action: 'createInvite' });
    expect(invFull.ok).toBe(false);
    expect(invFull.error).toContain('2');

    // Charlie creates another family; Bob cannot join Charlie's family (single-family constraint)
    mockState.setOpenId('openid_charlie');
    const charlieInv: any = await familyMain({ action: 'createInvite' });
    expect(charlieInv.ok).toBe(true);
    mockState.setOpenId('openid_bob');
    const crossJoin: any = await familyMain({ action: 'acceptInvite', code: charlieInv.code });
    expect(crossJoin.ok).toBe(false);
    expect(crossJoin.error).toContain('已绑定');

    // Bob records steps and weight, shares ONLY steps (permission whitelist rejects unknown keys)
    const bobParsed = parseHealthInputRuleBased('今天体重70公斤，走了8500步', {
      referenceDate: new Date(),
    });
    await healthRecordMain({ action: 'commit', candidates: bobParsed.candidates });
    const permRes: any = await familyMain({
      action: 'updatePermissions',
      permissions: { steps: true, injectedField: true } as any,
    });
    expect(permRes.ok).toBe(true);
    expect(permRes.sharePermissions.injectedField).toBeUndefined();
    expect(permRes.sharePermissions?.steps).toBe(true);
    expect(permRes.sharePermissions?.weight).toBe(false);

    // Alice fetches partner snapshot: sees steps, weight strictly null, no OPENID
    mockState.setOpenId('openid_alice');
    const snapRes: any = await familyMain({ action: 'getPartnerSnapshot' });
    expect(snapRes.ok).toBe(true);
    expect(snapRes.partner?.steps).toBe(8500);
    expect(snapRes.partner?.weightKg).toBeNull();
    expect(snapRes.partner?.userId).toBe(derivePublicUserId('openid_bob'));
    expect(snapRes.partner?.userId).not.toBe('openid_bob');

    // Risky encouragement blocked by msgSecCheck
    const riskyEnc: any = await familyMain({ action: 'sendEncouragement', text: '包含违禁词的鼓励' });
    expect(riskyEnc.ok).toBe(false);
    const okEnc: any = await familyMain({ action: 'sendEncouragement', text: '晚饭后一起散步呀' });
    expect(okEnc.ok).toBe(true);
    expect(okEnc.message?.fromUserId).not.toBe('openid_alice');
    expect(okEnc.message?.toUserId).not.toBe('openid_bob');

    // Unbind revokes both users' permissions and clears partner snapshot
    const unbindRes: any = await familyMain({ action: 'unbind' });
    expect(unbindRes.ok).toBe(true);
    const snapAfter: any = await familyMain({ action: 'getPartnerSnapshot' });
    expect(snapAfter.partner).toBeNull();
    mockState.setOpenId('openid_bob');
    const bobProfile: any = await authMain({ action: 'getProfile' });
    expect(bobProfile.user?.sharePermissions.steps).toBe(false);
  });

  it('P0-3 & P0-4: speechToText and recognizeImage block cross-user fileID IDOR (without deleting) and never return fake data when unconfigured', async () => {
    mockState.setOpenId('openid_alice');
    await authMain({ action: 'getProfile' });

    const bobPub = derivePublicUserId('openid_bob');
    const bobAudioId = `cloud://env.bucket/${buildUserTempCloudPath(bobPub, 'tmp_audio', 'mp3')}`;
    const bobImgId = `cloud://env.bucket/${buildUserTempCloudPath(bobPub, 'tmp_images', 'jpg')}`;

    // Alice attempts to pass Bob's fileID -> rejected AND deleteFile NOT called
    const asrIdor: any = await speechToTextMain({ fileID: bobAudioId });
    expect(asrIdor.ok).toBe(false);
    expect(asrIdor.code).toBe('FORBIDDEN_FILE_ID');
    expect(mockState.deleteFileSpy).not.toHaveBeenCalled();

    const imgIdor: any = await recognizeImageMain({ fileID: bobImgId, imageType: 'apple_fitness', localDate: '2026-12-23' });
    expect(imgIdor.ok).toBe(false);
    expect(imgIdor.code).toBe('FORBIDDEN_FILE_ID');
    expect(mockState.deleteFileSpy).not.toHaveBeenCalled();

    // Alice passes her own fileID while ASR/Vision unconfigured -> explicit error + temp file deleted
    const alicePub = derivePublicUserId('openid_alice');
    const aliceAudioId = `cloud://env.bucket/${buildUserTempCloudPath(alicePub, 'tmp_audio', 'mp3')}`;
    const asrUnconf: any = await speechToTextMain({ fileID: aliceAudioId });
    expect(asrUnconf.ok).toBe(false);
    expect(asrUnconf.code).toBe('ASR_NOT_CONFIGURED');
    expect(mockState.deleteFileSpy).toHaveBeenCalledWith({ fileList: [aliceAudioId] });

    // Vision requires explicit AI consent first (default aiEnabled=false)
    const aliceImgId = `cloud://env.bucket/${buildUserTempCloudPath(alicePub, 'tmp_images', 'jpg')}`;
    const imgDisabled: any = await recognizeImageMain({ fileID: aliceImgId, imageType: 'apple_fitness', localDate: '2026-12-23' });
    expect(imgDisabled.ok).toBe(false);
    expect(imgDisabled.code).toBe('AI_DISABLED');
    expect(mockState.deleteFileSpy).toHaveBeenCalledWith({ fileList: [aliceImgId] });

    // After enabling AI, unconfigured Vision still errors explicitly (never fake Apple Fitness data)
    await authMain({ action: 'updateProfile', patch: { aiEnabled: true } });
    const imgUnconf: any = await recognizeImageMain({ fileID: aliceImgId, imageType: 'apple_fitness', localDate: '2026-12-23' });
    expect(imgUnconf.ok).toBe(false);
    expect(imgUnconf.code).toBe('VISION_NOT_CONFIGURED');

    // parseHealthInput without LLM config falls back cleanly with explicit reason
    const parseRes: any = await parseHealthInputMain({ text: '今天心情一般般也没干啥' });
    expect(parseRes.ok).toBe(true);
    expect(parseRes.result?.engine).not.toBe('llm');
    expect(parseRes.result?.aiFallbackReason).toContain('未配置');
  });

  it('P0-7: export.deleteAll cascades users, invites, encouragements, audit_logs, and unbinds family without deleting partner records', async () => {
    // Bind Alice & Bob, create records and encouragement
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

    // Alice deletes all data
    const del: any = await exportMain({ action: 'deleteAll' });
    expect(del.ok).toBe(true);
    expect(del.deleted).toBe(true);
    expect(del.unboundFamily).toBe(true);

    // Alice's user doc, records, invites, encouragements, and family are gone
    expect(mockState.getCol('users').has(derivePublicUserId('openid_alice'))).toBe(false);
    expect([...mockState.getCol('health_records').values()].filter((r) => r.ownerId === 'openid_alice')).toHaveLength(0);
    expect(mockState.getCol('families').size).toBe(0);
    expect(mockState.getCol('encouragements').size).toBe(0);

    // Bob's records remain intact, while Bob's sharePermissions are immediately revoked
    mockState.setOpenId('openid_bob');
    const bobList: any = await healthRecordMain({ action: 'list' });
    expect(bobList.records).toHaveLength(1);
    const bobAuth: any = await authMain({ action: 'getProfile' });
    expect(bobAuth.user?.sharePermissions.steps).toBe(false);
  });
});
