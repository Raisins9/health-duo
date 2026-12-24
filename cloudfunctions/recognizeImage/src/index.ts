import crypto from 'node:crypto';
import cloud from 'wx-server-sdk';
import { validateImageExtraction } from '@shared/parser/imageExtractionValidator';
import type { ImageScreenshotType, RawImageMetricBlock } from '@shared/schema/types';
import { derivePublicUserId, isOwnedTempFileId } from '@shared/utils/idempotency';
import {
  checkAiQuotaStatus,
  recordAiUsage,
  resolveUserDoc,
  safeDocGet,
} from '../../common/src/cloudHelpers';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB cap

function inferImageMime(fileID: string): string {
  const lower = fileID.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function parseVisionBlocks(rawContent: string): RawImageMetricBlock[] {
  const cleaned = rawContent.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  const parsed = JSON.parse(cleaned) as { blocks?: RawImageMetricBlock[] } | RawImageMetricBlock[];
  if (Array.isArray(parsed)) return parsed;
  if (parsed && Array.isArray(parsed.blocks)) return parsed.blocks;
  return [];
}

/**
 * 多模态截图识别云函数：
 * 1) 严格校验 fileID 归属当前 OPENID 的 tmp_images/<publicUserId>/ 目录；
 * 2) 校验用户 AI 授权开关与月度/分钟配额；
 * 3) 未配置视觉模型时明确报错，绝不回退硬编码假数据；
 * 4) 经过 validateImageExtraction 拦截全年/7日平均值与热量目标混淆，并查询 import_fingerprints 防重；
 * 5) finally 中强制删除已校验归属的临时图片副本。
 */
export async function main(event: {
  fileID?: string;
  imageType: ImageScreenshotType;
  localDate: string;
}) {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, error: '未登录' };

  if (!event.fileID || !isOwnedTempFileId(event.fileID, OPENID, 'tmp_images')) {
    return {
      ok: false,
      code: 'FORBIDDEN_FILE_ID',
      error: '非法或非本人的临时图片路径，已拒绝访问',
    };
  }

  const verifiedFileID = event.fileID;
  const db = cloud.database();

  try {
    const userResolved = await resolveUserDoc(db, OPENID);
    const quota = await checkAiQuotaStatus(db, OPENID, userResolved?.doc ?? null);
    if (!quota.allowed) {
      return {
        ok: false,
        code: quota.code,
        error: quota.reason ?? 'AI 截图识别未授权或额度已用完',
      };
    }

    const visionProvider = (process.env.VISION_PROVIDER || '').trim().toLowerCase();
    const visionBaseUrl = (process.env.VISION_API_BASE_URL || '').trim();
    const visionApiKey = (process.env.VISION_API_KEY || '').trim();
    const visionModel = (process.env.VISION_MODEL || '').trim();

    if (visionProvider !== 'openai_compatible' || !visionBaseUrl || !visionApiKey || !visionModel) {
      return {
        ok: false,
        code: 'VISION_NOT_CONFIGURED',
        error: '云端图片视觉识别服务尚未配置，暂不支持截图识别，请改用语音或文字记录。',
      };
    }

    const dl = await cloud.downloadFile({ fileID: verifiedFileID });
    const imgBuf = dl?.fileContent;
    if (!imgBuf || imgBuf.length === 0) {
      return { ok: false, code: 'EMPTY_IMAGE', error: '图片文件为空，请重新选择' };
    }
    if (imgBuf.length > MAX_IMAGE_BYTES) {
      return { ok: false, code: 'IMAGE_TOO_LARGE', error: '图片体积超过 5MB 上限，请压缩后重试' };
    }

    const imageSha256 = crypto.createHash('sha256').update(imgBuf).digest('hex');
    const publicUserId = derivePublicUserId(OPENID);
    const mime = inferImageMime(verifiedFileID);
    const dataUrl = `data:${mime};base64,${imgBuf.toString('base64')}`;

    const controller = new AbortController();
    const timeoutMs = Number(process.env.VISION_TIMEOUT_MS || 15000);
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let resp: Response;
    try {
      const endpoint = `${visionBaseUrl.replace(/\/$/, '')}/chat/completions`;
      resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${visionApiKey}`,
        },
        body: JSON.stringify({
          model: visionModel,
          temperature: 0,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content:
                '你是健康截图字段提取器。请从图片中提取可见健康数值块，仅输出合法 JSON：' +
                '{"blocks":[{"label":"字段标签","rawText":"原文","value":数值或字符串,"unit":"单位","contextHint":"today"|"7d_avg"|"year_avg"|"goal"|"total_energy"|"active_energy"|"single_workout"|"daily_total"|"unknown"}]}。' +
                '不要编造图片中不存在的数据，不要输出医疗诊断。',
            },
            {
              role: 'user',
              content: [
                { type: 'text', text: `截图类型：${event.imageType}，目标日期：${event.localDate}` },
                { type: 'image_url', image_url: { url: dataUrl } },
              ],
            },
          ],
        }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!resp.ok) {
      return {
        ok: false,
        code: 'VISION_HTTP_ERROR',
        error: `视觉识别服务请求失败（HTTP ${resp.status}），请改用文字记录`,
      };
    }

    await recordAiUsage(db, OPENID, quota);
    const body = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const content = body?.choices?.[0]?.message?.content ?? '';
    const blocks = content ? parseVisionBlocks(content) : [];

    // Check duplicate fingerprint in DB using deterministic doc ID
    const preValidation = validateImageExtraction({
      imageType: event.imageType,
      localDate: event.localDate,
      blocks,
      rawTextForFingerprint: imageSha256,
    });
    const fpDoc = await safeDocGet(db.collection('import_fingerprints'), `${publicUserId}_${preValidation.fingerprint}`);
    const existingFingerprints = fpDoc ? new Set([preValidation.fingerprint]) : new Set<string>();

    const validation = validateImageExtraction({
      imageType: event.imageType,
      localDate: event.localDate,
      blocks,
      existingFingerprints,
      rawTextForFingerprint: imageSha256,
    });
    return { ok: true, validation };
  } catch {
    return {
      ok: false,
      code: 'VISION_RUNTIME_ERROR',
      error: '截图识别服务暂时不可用，请改用文字记录',
    };
  } finally {
    try {
      await cloud.deleteFile({ fileList: [verifiedFileID] });
    } catch {
      console.warn('[recognizeImage] temp image cleanup skipped');
    }
  }
}
