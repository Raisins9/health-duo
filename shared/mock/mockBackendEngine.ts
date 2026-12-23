import { computeDailySummary } from '../calculations/dailySummary';
import { computeTrendSeries } from '../calculations/trendAnalytics';
import { generateWeeklyReport } from '../calculations/weeklyReport';
import { computeWorkModeComparison } from '../calculations/workModeComparison';
import { WORK_MODE_LABELS } from '../schema/jsonSchema';
import type {
  DailySummary,
  EncouragementMessage,
  ExportBundle,
  FamilyInvite,
  FamilySpace,
  HealthRecord,
  LabValue,
  MealValue,
  MetricType,
  ParsedFieldCandidate,
  PartnerSnapshot,
  ReminderItem,
  SharePermissionKey,
  SharePermissions,
  TrendSeriesResult,
  UserGoals,
  UserProfile,
  WeeklyReport,
  WorkModeComparisonResult,
} from '../schema/types';
import { DEMO_USER_LIN_ID, DEMO_USER_SU_ID, createSeedState } from './seed90Days';
import { buildIdempotencyKey, generateId } from '../utils/idempotency';
import {
  DEFAULT_TIMEZONE,
  addDaysToLocalDate,
  buildIsoWithTimezone,
  formatLocalTime,
} from '../utils/time';
import { assertOwnerIsolation, validateParsedCandidate } from '../validation/recordValidator';

export interface UndoEntry {
  actionId: string;
  ownerId: string;
  kind: 'create' | 'modify';
  recordIds: string[];
  previousSnapshots?: Array<{ recordId: string; value: HealthRecord['value']; displayValue?: string; version: number }>;
  label: string;
  createdAt: string;
}

export interface OfflineQueueItem {
  queueId: string;
  ownerId: string;
  candidates: ParsedFieldCandidate[];
  queuedAt: string;
  idempotencyNonce: string;
}

export interface MockEngineSnapshot {
  todayDate: string;
  activeUserId: string;
  users: Record<string, UserProfile>;
  records: HealthRecord[];
  family: FamilySpace | null;
  invites: FamilyInvite[];
  encouragements: EncouragementMessage[];
  reminders: ReminderItem[];
  importFingerprints: Array<{ ownerId: string; fingerprint: string }>;
  undoStack: UndoEntry[];
  offlineQueue: OfflineQueueItem[];
}

export class MockBackendEngine {
  private state: MockEngineSnapshot;
  private isOffline = false;
  private readonly nowProvider: () => Date;

  constructor(options?: { anchorDate?: Date; initialSnapshot?: MockEngineSnapshot }) {
    this.nowProvider = () => options?.anchorDate ?? new Date();
    if (options?.initialSnapshot) {
      this.state = structuredClone(options.initialSnapshot);
    } else {
      const seed = createSeedState(this.nowProvider());
      this.state = {
        todayDate: seed.todayDate,
        activeUserId: DEMO_USER_LIN_ID,
        users: seed.users,
        records: seed.records,
        family: seed.family,
        invites: [],
        encouragements: seed.encouragements,
        reminders: seed.reminders,
        importFingerprints: [],
        undoStack: [],
        offlineQueue: [],
      };
    }
  }

  public getSnapshot(): MockEngineSnapshot {
    return structuredClone(this.state);
  }

  public getTodayDate(): string {
    return this.state.todayDate;
  }

  public setOfflineMode(offline: boolean): void {
    this.isOffline = offline;
  }

  public isOfflineMode(): boolean {
    return this.isOffline;
  }

  public getCurrentUser(userId?: string): UserProfile {
    const id = userId ?? this.state.activeUserId;
    const u = this.state.users[id];
    if (!u) throw new Error(`用户不存在: ${id}`);
    return structuredClone(u);
  }

  public switchActiveUser(userId: string): UserProfile {
    if (!this.state.users[userId]) {
      throw new Error(`未知用户: ${userId}`);
    }
    this.state.activeUserId = userId;
    return this.getCurrentUser(userId);
  }

  public getUserRecords(ownerId: string, requestedOwnerId?: string): HealthRecord[] {
    const check = assertOwnerIsolation(ownerId, ownerId, requestedOwnerId);
    if (!check.allowed) {
      throw new Error(check.reason);
    }
    return this.state.records
      .filter((r) => r.ownerId === ownerId && !r.deleted)
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  }

  public getExistingFingerprints(ownerId: string): Set<string> {
    return new Set(
      this.state.importFingerprints
        .filter((f) => f.ownerId === ownerId)
        .map((f) => f.fingerprint),
    );
  }

  public commitCandidates(params: {
    authenticatedUserId: string;
    requestedOwnerId?: string;
    candidates: ParsedFieldCandidate[];
    rawUtterance?: string;
    imageFingerprint?: string;
    clientNonce?: string;
  }): {
    savedRecords: HealthRecord[];
    duplicateSkipped: number;
    queuedOffline: boolean;
    undoEntry?: UndoEntry;
    errors: string[];
  } {
    const authId = params.authenticatedUserId;
    const guard = assertOwnerIsolation(authId, authId, params.requestedOwnerId);
    if (!guard.allowed) {
      return {
        savedRecords: [],
        duplicateSkipped: 0,
        queuedOffline: false,
        errors: [guard.reason ?? '越权操作已被拦截'],
      };
    }

    if (params.candidates.some((c) => c.intent === 'unauthorized_partner_edit')) {
      return {
        savedRecords: [],
        duplicateSkipped: 0,
        queuedOffline: false,
        errors: ['不能通过自然语言修改伴侣的数据'],
      };
    }

    if (this.isOffline) {
      const qItem: OfflineQueueItem = {
        queueId: generateId('q'),
        ownerId: authId,
        candidates: structuredClone(params.candidates),
        queuedAt: new Date().toISOString(),
        idempotencyNonce: params.clientNonce ?? generateId('nonce'),
      };
      this.state.offlineQueue.push(qItem);
      return {
        savedRecords: [],
        duplicateSkipped: 0,
        queuedOffline: true,
        errors: [],
      };
    }

    if (params.imageFingerprint) {
      const existing = this.getExistingFingerprints(authId);
      if (existing.has(params.imageFingerprint)) {
        return {
          savedRecords: [],
          duplicateSkipped: params.candidates.length,
          queuedOffline: false,
          errors: ['检测到重复截图指纹，已阻止重复导入'],
        };
      }
    }

    const savedRecords: HealthRecord[] = [];
    const errors: string[] = [];
    let duplicateSkipped = 0;
    const createdIds: string[] = [];
    const modifiedPrev: NonNullable<UndoEntry['previousSnapshots']> = [];
    const user = this.state.users[authId];
    const tz = user?.timezone ?? DEFAULT_TIMEZONE;
    const nowDate = this.nowProvider();
    const localTimeStr = formatLocalTime(nowDate, tz);
    const nowIso = new Date(Date.now()).toISOString();

    for (let idx = 0; idx < params.candidates.length; idx++) {
      const cand = params.candidates[idx];
      const check = validateParsedCandidate(cand);
      if (!check.valid) {
        errors.push(...check.issues.filter((i) => i.severity === 'error').map((i) => i.message));
        continue;
      }

      // Modify-last transactional update
      if (cand.intent === 'modify_last' && cand.diff?.targetRecordId) {
        const target = this.state.records.find(
          (r) => r.recordId === cand.diff!.targetRecordId && !r.deleted,
        );
        if (target) {
          const isoCheck = assertOwnerIsolation(target.ownerId, authId);
          if (!isoCheck.allowed) {
            errors.push(isoCheck.reason ?? '禁止修改他人记录');
            continue;
          }
          modifiedPrev.push({
            recordId: target.recordId,
            value: structuredClone(target.value),
            displayValue: target.displayValue,
            version: target.version,
          });
          target.value = structuredClone(cand.value);
          target.displayValue = cand.displayValue;
          target.updatedAt = nowIso;
          target.version += 1;
          target.meta = {
            ...target.meta,
            rawUtterance: params.rawUtterance,
            previousValue: modifiedPrev[modifiedPrev.length - 1].value,
          };
          savedRecords.push(structuredClone(target));
          continue;
        }
      }

      const idempotencyKey = buildIdempotencyKey({
        ownerId: authId,
        metricType: cand.metricType,
        localDate: cand.localDate,
        value: cand.value,
        entryMode: cand.entryMode,
        clientNonce: params.clientNonce ? `${params.clientNonce}_${idx}` : undefined,
      });

      const dup = this.state.records.find(
        (r) => !r.deleted && r.ownerId === authId && r.idempotencyKey === idempotencyKey,
      );
      if (dup) {
        duplicateSkipped++;
        continue;
      }

      const recId = generateId('rec');
      const occurredAt = buildIsoWithTimezone(cand.localDate, localTimeStr || '12:00', tz);
      const newRec: HealthRecord = {
        recordId: recId,
        ownerId: authId,
        metricType: cand.metricType,
        category: cand.category,
        value: structuredClone(cand.value),
        unit: cand.unit,
        displayValue: cand.displayValue,
        occurredAt,
        localDate: cand.localDate,
        timezone: tz,
        source: cand.source,
        confidence: cand.confidence,
        idempotencyKey,
        entryMode: cand.entryMode,
        meta: {
          rawUtterance: params.rawUtterance,
          measurementSource: cand.measurementSource,
          imageFingerprint: params.imageFingerprint,
          lowConfidenceReason: cand.lowConfidenceReason,
        },
        deleted: false,
        createdAt: nowIso,
        updatedAt: nowIso,
        version: 1,
      };
      this.state.records.push(newRec);
      createdIds.push(recId);
      savedRecords.push(structuredClone(newRec));
    }

    if (params.imageFingerprint && savedRecords.length > 0) {
      this.state.importFingerprints.push({
        ownerId: authId,
        fingerprint: params.imageFingerprint,
      });
    }

    let undoEntry: UndoEntry | undefined;
    if (createdIds.length > 0 || modifiedPrev.length > 0) {
      if (user) user.dataVersion += 1;
      undoEntry = {
        actionId: generateId('undo'),
        ownerId: authId,
        kind: modifiedPrev.length > 0 && createdIds.length === 0 ? 'modify' : 'create',
        recordIds: createdIds.length > 0 ? createdIds : modifiedPrev.map((m) => m.recordId),
        previousSnapshots: modifiedPrev.length > 0 ? modifiedPrev : undefined,
        label:
          savedRecords.length === 1
            ? `${modifiedPrev.length > 0 ? '修改' : '记录'} ${savedRecords[0].displayValue ?? ''}`
            : `保存 ${savedRecords.length} 条记录`,
        createdAt: new Date().toISOString(),
      };
      this.state.undoStack.push(undoEntry);
    }

    return { savedRecords, duplicateSkipped, queuedOffline: false, undoEntry, errors };
  }

  public flushOfflineQueue(authenticatedUserId: string): { synced: number; remaining: number } {
    if (this.isOffline) {
      return { synced: 0, remaining: this.state.offlineQueue.length };
    }
    const mine = this.state.offlineQueue.filter((q) => q.ownerId === authenticatedUserId);
    const others = this.state.offlineQueue.filter((q) => q.ownerId !== authenticatedUserId);
    this.state.offlineQueue = others;
    let synced = 0;
    for (const item of mine) {
      const res = this.commitCandidates({
        authenticatedUserId,
        candidates: item.candidates,
        clientNonce: item.idempotencyNonce,
      });
      synced += res.savedRecords.length;
    }
    return { synced, remaining: this.state.offlineQueue.length };
  }

  public getOfflineQueueCount(userId?: string): number {
    if (!userId) return this.state.offlineQueue.length;
    return this.state.offlineQueue.filter((q) => q.ownerId === userId).length;
  }

  public updateRecordValue(
    authenticatedUserId: string,
    recordId: string,
    newValue: HealthRecord['value'],
    newDisplayValue: string,
  ): HealthRecord {
    const rec = this.state.records.find((r) => r.recordId === recordId && !r.deleted);
    if (!rec) throw new Error('记录不存在');
    const guard = assertOwnerIsolation(rec.ownerId, authenticatedUserId);
    if (!guard.allowed) throw new Error(guard.reason);

    const prev = structuredClone(rec.value);
    const prevDisplay = rec.displayValue;
    const prevVer = rec.version;

    rec.value = structuredClone(newValue);
    rec.displayValue = newDisplayValue;
    rec.version += 1;
    rec.updatedAt = new Date().toISOString();
    rec.meta = { ...rec.meta, previousValue: prev };

    this.state.undoStack.push({
      actionId: generateId('undo'),
      ownerId: authenticatedUserId,
      kind: 'modify',
      recordIds: [recordId],
      previousSnapshots: [{ recordId, value: prev, displayValue: prevDisplay, version: prevVer }],
      label: `修改为 ${newDisplayValue}`,
      createdAt: new Date().toISOString(),
    });
    if (this.state.users[authenticatedUserId]) this.state.users[authenticatedUserId].dataVersion += 1;
    return structuredClone(rec);
  }

  public deleteRecord(authenticatedUserId: string, recordId: string): boolean {
    const rec = this.state.records.find((r) => r.recordId === recordId && !r.deleted);
    if (!rec) return false;
    const guard = assertOwnerIsolation(rec.ownerId, authenticatedUserId);
    if (!guard.allowed) throw new Error(guard.reason);
    rec.deleted = true;
    rec.version += 1;
    rec.updatedAt = new Date().toISOString();
    if (this.state.users[authenticatedUserId]) this.state.users[authenticatedUserId].dataVersion += 1;
    return true;
  }

  public undoLastAction(authenticatedUserId: string): { undone: boolean; label?: string } {
    for (let i = this.state.undoStack.length - 1; i >= 0; i--) {
      const entry = this.state.undoStack[i];
      if (entry.ownerId !== authenticatedUserId) continue;
      this.state.undoStack.splice(i, 1);

      if (entry.kind === 'create') {
        for (const id of entry.recordIds) {
          const rec = this.state.records.find((r) => r.recordId === id);
          if (rec && rec.ownerId === authenticatedUserId) {
            rec.deleted = true;
            rec.version += 1;
          }
        }
      } else if (entry.kind === 'modify' && entry.previousSnapshots) {
        for (const snap of entry.previousSnapshots) {
          const rec = this.state.records.find((r) => r.recordId === snap.recordId);
          if (rec && rec.ownerId === authenticatedUserId) {
            rec.value = structuredClone(snap.value);
            rec.displayValue = snap.displayValue;
            rec.version = snap.version + 1;
          }
        }
      }
      if (this.state.users[authenticatedUserId]) this.state.users[authenticatedUserId].dataVersion += 1;
      return { undone: true, label: entry.label };
    }
    return { undone: false };
  }

  public getLatestUndoEntry(authenticatedUserId: string): UndoEntry | null {
    for (let i = this.state.undoStack.length - 1; i >= 0; i--) {
      if (this.state.undoStack[i].ownerId === authenticatedUserId) {
        return structuredClone(this.state.undoStack[i]);
      }
    }
    return null;
  }

  public getDailySummary(userId: string, localDate?: string): DailySummary {
    const user = this.state.users[userId];
    if (!user) throw new Error('用户不存在');
    return computeDailySummary({
      records: this.state.records.filter((r) => r.ownerId === userId),
      localDate: localDate ?? this.state.todayDate,
      goals: user.goals,
      heightCm: user.heightCm,
    });
  }

  public getTrendSeries(
    userId: string,
    metricType: MetricType,
    startDate: string,
    endDate: string,
  ): TrendSeriesResult {
    return computeTrendSeries({
      records: this.state.records.filter((r) => r.ownerId === userId),
      metricType,
      startDate,
      endDate,
    });
  }

  public getWorkModeComparison(userId: string, days = 90): WorkModeComparisonResult {
    return computeWorkModeComparison({
      records: this.state.records.filter((r) => r.ownerId === userId),
      startDate: addDaysToLocalDate(this.state.todayDate, -(days - 1)),
      endDate: this.state.todayDate,
    });
  }

  public getWeeklyReport(userId: string, endLocalDate?: string): WeeklyReport {
    return generateWeeklyReport({
      records: this.state.records.filter((r) => r.ownerId === userId),
      endLocalDate: endLocalDate ?? this.state.todayDate,
    });
  }

  public getLatestLabRecords(userId: string): Array<{
    metricType: MetricType;
    latest: HealthRecord;
    previous?: HealthRecord;
  }> {
    const labs = this.state.records
      .filter((r) => r.ownerId === userId && !r.deleted && r.category === 'lab')
      .sort((a, b) => b.localDate.localeCompare(a.localDate));

    const grouped = new Map<MetricType, HealthRecord[]>();
    for (const r of labs) {
      const arr = grouped.get(r.metricType) ?? [];
      arr.push(r);
      grouped.set(r.metricType, arr);
    }

    const result: Array<{ metricType: MetricType; latest: HealthRecord; previous?: HealthRecord }> = [];
    for (const [metricType, arr] of grouped.entries()) {
      result.push({ metricType, latest: arr[0], previous: arr[1] });
    }
    return result;
  }

  // ===== Family & Field-level Privacy =====

  public getFamilySpace(userId: string): FamilySpace | null {
    if (!this.state.family || !this.state.family.memberIds.includes(userId)) {
      return null;
    }
    return structuredClone(this.state.family);
  }

  public createInviteCode(creatorId: string, nowMs: number = Date.now()): FamilyInvite {
    if (!this.state.family) {
      this.state.family = {
        familyId: generateId('fam'),
        name: '我们的健康小家',
        memberIds: [creatorId],
        createdAt: new Date(nowMs).toISOString(),
        challenges: [],
      };
    }
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const invite: FamilyInvite = {
      code,
      creatorId,
      familyId: this.state.family.familyId,
      createdAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(nowMs + 15 * 60 * 1000).toISOString(),
      used: false,
    };
    this.state.invites.push(invite);
    return structuredClone(invite);
  }

  public acceptInviteCode(
    partnerId: string,
    code: string,
    nowMs: number = Date.now(),
  ): { ok: boolean; error?: string; family?: FamilySpace } {
    const invite = this.state.invites.find((inv) => inv.code === code.trim());
    if (!invite) return { ok: false, error: '邀请码无效' };
    if (invite.used) return { ok: false, error: '该邀请码已被使用（仅限一次性使用）' };
    if (Date.parse(invite.expiresAt) <= nowMs) return { ok: false, error: '邀请码已过期（有效期15分钟）' };
    if (invite.creatorId === partnerId) return { ok: false, error: '不能使用自己生成的邀请码绑定' };

    invite.used = true;
    invite.usedBy = partnerId;

    this.state.family = {
      familyId: invite.familyId,
      name: `${this.state.users[invite.creatorId]?.nickname ?? '我'} & ${this.state.users[partnerId]?.nickname ?? '伴侣'}的小家`,
      memberIds: [invite.creatorId, partnerId],
      createdAt: new Date(nowMs).toISOString(),
      challenges: createSeedState(this.nowProvider()).family.challenges,
    };
    return { ok: true, family: structuredClone(this.state.family) };
  }

  public unbindFamily(authenticatedUserId: string): { ok: boolean } {
    if (!this.state.family || !this.state.family.memberIds.includes(authenticatedUserId)) {
      return { ok: false };
    }
    const members = [...this.state.family.memberIds];
    this.state.family = null;
    // Immediately revoke all sharing permissions for both partners upon unbind
    for (const id of members) {
      const u = this.state.users[id];
      if (u) {
        u.sharePermissions = {
          goals: false,
          steps: false,
          exercise: false,
          sleep: false,
          weight: false,
          diet: false,
          labs: false,
        };
      }
    }
    return { ok: true };
  }

  public updateSharePermissions(
    authenticatedUserId: string,
    patch: Partial<SharePermissions>,
  ): SharePermissions {
    const user = this.state.users[authenticatedUserId];
    if (!user) throw new Error('用户不存在');
    user.sharePermissions = { ...user.sharePermissions, ...patch };
    user.updatedAt = new Date().toISOString();
    return { ...user.sharePermissions };
  }

  /**
   * Read-only partner projection strictly respecting partner's 7 independent share switches.
   * When unbound or permission is false, the field is strictly null.
   */
  public getPartnerSnapshot(viewerUserId: string): PartnerSnapshot | null {
    const family = this.state.family;
    if (!family || !family.memberIds.includes(viewerUserId)) return null;
    const partnerId = family.memberIds.find((id) => id !== viewerUserId);
    if (!partnerId) return null;
    const partner = this.state.users[partnerId];
    if (!partner) return null;

    const perms = partner.sharePermissions;
    const sharedKeys = (Object.keys(perms) as SharePermissionKey[]).filter((k) => perms[k]);
    const summary = this.getDailySummary(partnerId, this.state.todayDate);

    const ratios = [
      summary.rings.activityRatio,
      summary.rings.exerciseRatio,
      summary.rings.waterRatio,
    ].filter((v): v is number => v !== null);
    const goalCompletionRate =
      ratios.length > 0
        ? Math.min(1, Math.round((ratios.reduce((a, b) => a + Math.min(1, b), 0) / 3) * 100) / 100)
        : null;

    const completedTasksToday: string[] = [];
    if (perms.goals || perms.steps) {
      if ((summary.steps ?? 0) >= partner.goals.dailySteps) completedTasksToday.push('步数达标');
    }
    if (perms.goals || perms.exercise) {
      if ((summary.exerciseMinutes ?? 0) >= partner.goals.dailyExerciseMinutes) completedTasksToday.push('完成锻炼');
    }
    if (perms.goals && (summary.waterMl ?? 0) >= partner.goals.dailyWaterMl) {
      completedTasksToday.push('饮水达标');
    }

    const meals = perms.diet
      ? summary.records
          .filter((r) => r.category === 'diet')
          .map((r) => (r.value as MealValue).items.join('、'))
      : null;

    const latestLabs = perms.labs
      ? this.getLatestLabRecords(partnerId).map((l) => {
          const val = l.latest.value as LabValue;
          return {
            name: val.indicatorName,
            display: `${val.numericValue ?? val.textValue ?? ''} ${val.unit}`.trim(),
            status: val.status ?? 'unknown',
          };
        })
      : null;

    return {
      userId: partner.userId,
      nickname: partner.nickname,
      avatarEmoji: partner.avatarEmoji,
      avatarBg: partner.avatarBg,
      sharedKeys,
      goalCompletionRate: perms.goals ? goalCompletionRate : null,
      steps: perms.steps ? summary.steps : null,
      exerciseMinutes: perms.exercise ? summary.exerciseMinutes : null,
      sleepMinutes: perms.sleep ? summary.sleepMinutes : null,
      weightKg: perms.weight ? summary.weightKg : null,
      meals,
      latestLabs,
      workModeLabel: summary.workMode ? WORK_MODE_LABELS[summary.workMode] : null,
      completedTasksToday,
    };
  }

  public getEncouragements(userId: string): EncouragementMessage[] {
    if (!this.state.family || !this.state.family.memberIds.includes(userId)) return [];
    return this.state.encouragements
      .filter((e) => e.familyId === this.state.family!.familyId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public sendEncouragement(fromUserId: string, text: string, emoji = '💚'): EncouragementMessage {
    if (!this.state.family || !this.state.family.memberIds.includes(fromUserId)) {
      throw new Error('请先建立家庭绑定关系');
    }
    const toUserId = this.state.family.memberIds.find((id) => id !== fromUserId);
    if (!toUserId) throw new Error('家庭中暂无伴侣成员');
    const msg: EncouragementMessage = {
      id: generateId('enc'),
      familyId: this.state.family.familyId,
      fromUserId,
      toUserId,
      text: text.trim().slice(0, 120),
      emoji,
      createdAt: new Date().toISOString(),
    };
    this.state.encouragements.push(msg);
    return structuredClone(msg);
  }

  public updateGoals(authenticatedUserId: string, patch: Partial<UserGoals>): UserGoals {
    const user = this.state.users[authenticatedUserId];
    if (!user) throw new Error('用户不存在');
    user.goals = { ...user.goals, ...patch };
    user.updatedAt = new Date().toISOString();
    return { ...user.goals };
  }

  public setAiEnabled(authenticatedUserId: string, enabled: boolean): boolean {
    const user = this.state.users[authenticatedUserId];
    if (!user) throw new Error('用户不存在');
    user.aiEnabled = enabled;
    user.updatedAt = new Date().toISOString();
    return user.aiEnabled;
  }

  public getReminders(authenticatedUserId: string): ReminderItem[] {
    return structuredClone(this.state.reminders.filter((r) => r.ownerId === authenticatedUserId));
  }

  public addReminder(
    authenticatedUserId: string,
    title: string,
    dueDate: string,
    type: ReminderItem['type'] = 'lab_review',
    authorized = false,
  ): ReminderItem {
    const item: ReminderItem = {
      id: generateId('rem'),
      ownerId: authenticatedUserId,
      title,
      dueDate,
      type,
      channel: authorized ? 'subscribe_message' : 'in_app_todo',
      authorized,
      completed: false,
      note: authorized ? '已获微信订阅授权（待真机模板下发）' : '未获得订阅授权，已保存为小程序内温和待办',
    };
    this.state.reminders.push(item);
    return structuredClone(item);
  }

  // ===== Export / Import / Delete =====

  public exportUserBundle(authenticatedUserId: string): ExportBundle {
    const user = this.getCurrentUser(authenticatedUserId);
    const records = this.getUserRecords(authenticatedUserId);
    const reminders = this.getReminders(authenticatedUserId);
    return {
      schemaVersion: '1.0.0',
      exportedAt: new Date().toISOString(),
      timezone: user.timezone,
      user: {
        nickname: user.nickname,
        heightCm: user.heightCm,
        timezone: user.timezone,
        goals: user.goals,
        sharePermissions: user.sharePermissions,
      },
      records,
      reminders,
    };
  }

  public exportUserCsv(authenticatedUserId: string): string {
    const records = this.getUserRecords(authenticatedUserId);
    const headers = ['recordId', 'localDate', 'category', 'metricType', 'displayValue', 'unit', 'entryMode', 'source', 'confidence', 'occurredAt'];
    const escapeCell = (v: unknown) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = records.map((r) =>
      [r.recordId, r.localDate, r.category, r.metricType, r.displayValue ?? r.value, r.unit, r.entryMode, r.source, r.confidence, r.occurredAt]
        .map(escapeCell)
        .join(','),
    );
    return [headers.join(','), ...rows].join('\n');
  }

  /**
   * Compatible with JSON export bundle and future iOS Shortcut JSON payloads.
   */
  public importUserJson(
    authenticatedUserId: string,
    payload: { records?: Array<Partial<HealthRecord>> },
  ): { imported: number; skippedDuplicates: number } {
    const incoming = payload.records ?? [];
    let imported = 0;
    let skippedDuplicates = 0;
    for (const raw of incoming) {
      if (!raw.metricType || !raw.category || raw.value === undefined || !raw.localDate) continue;
      const idemKey =
        raw.idempotencyKey ??
        buildIdempotencyKey({
          ownerId: authenticatedUserId,
          metricType: raw.metricType,
          localDate: raw.localDate,
          value: raw.value,
          entryMode: raw.entryMode ?? 'point',
        });
      const exists = this.state.records.some(
        (r) => !r.deleted && r.ownerId === authenticatedUserId && r.idempotencyKey === idemKey,
      );
      if (exists) {
        skippedDuplicates++;
        continue;
      }
      const nowIso = new Date().toISOString();
      this.state.records.push({
        recordId: generateId('imp'),
        ownerId: authenticatedUserId, // Always forced to authenticated user!
        metricType: raw.metricType,
        category: raw.category,
        value: structuredClone(raw.value),
        unit: raw.unit ?? '',
        displayValue: raw.displayValue,
        occurredAt: raw.occurredAt ?? buildIsoWithTimezone(raw.localDate, '12:00'),
        localDate: raw.localDate,
        timezone: raw.timezone ?? DEFAULT_TIMEZONE,
        source: raw.source ?? 'import_json',
        confidence: raw.confidence ?? 0.9,
        idempotencyKey: idemKey,
        entryMode: raw.entryMode ?? 'point',
        meta: raw.meta,
        deleted: false,
        createdAt: nowIso,
        updatedAt: nowIso,
        version: 1,
      });
      imported++;
    }
    if (this.state.users[authenticatedUserId]) this.state.users[authenticatedUserId].dataVersion += 1;
    return { imported, skippedDuplicates };
  }

  public deleteAllUserData(authenticatedUserId: string): { deletedRecords: number } {
    const before = this.state.records.length;
    this.state.records = this.state.records.filter((r) => r.ownerId !== authenticatedUserId);
    const deletedRecords = before - this.state.records.length;
    this.state.reminders = this.state.reminders.filter((r) => r.ownerId !== authenticatedUserId);
    this.state.importFingerprints = this.state.importFingerprints.filter((f) => f.ownerId !== authenticatedUserId);
    this.state.undoStack = this.state.undoStack.filter((u) => u.ownerId !== authenticatedUserId);
    this.state.offlineQueue = this.state.offlineQueue.filter((q) => q.ownerId !== authenticatedUserId);
    if (this.state.family?.memberIds.includes(authenticatedUserId)) {
      this.unbindFamily(authenticatedUserId);
    }
    if (this.state.users[authenticatedUserId]) {
      this.state.users[authenticatedUserId].dataVersion += 1;
    }
    return { deletedRecords };
  }

  public getDemoPartnerId(viewerUserId: string): string {
    return viewerUserId === DEMO_USER_LIN_ID ? DEMO_USER_SU_ID : DEMO_USER_LIN_ID;
  }
}
