import cloud from 'wx-server-sdk';
import { isOwnedTempFileId } from '@shared/utils/idempotency';
import { signTencentCloudTC3 } from '../../common/src/cloudHelpers';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });

const ALLOWED_FORMATS = new Set(['mp3', 'wav', 'aac', 'm4a', 'silk', 'pcm', 'ogg-opus']);
const MAX_AUDIO_BYTES = 3 * 1024 * 1024; // Tencent SentenceRecognition base64 limit (3MB)

/**
 * 语音转文字云函数（WechatSI 插件不可用时的可替换云端 ASR 适配器）。
 * 安全原则：
 * 1) 严格校验 fileID 归属当前 OPENID 的 tmp_audio/<publicUserId>/ 目录，杜绝跨用户任意删除/读取；
 * 2) 仅在校验通过后于 finally 中删除临时音频文件，默认不长期留存录音；
 * 3) 未配置外部密钥时明确返回错误并提示降级文字输入，绝不返回伪造成功结果。
 */
export async function main(event: { fileID?: string; format?: string }) {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, error: '未登录' };
  if (!event.fileID || !isOwnedTempFileId(event.fileID, OPENID, 'tmp_audio')) {
    return {
      ok: false,
      code: 'FORBIDDEN_FILE_ID',
      fallbackToText: true,
      error: '非法或非本人的临时音频路径，已拒绝访问',
    };
  }

  const verifiedFileID = event.fileID;
  const provider = (process.env.ASR_PROVIDER || '').trim().toLowerCase();
  const secretId = (process.env.TENCENT_SECRET_ID || '').trim();
  const secretKey = (process.env.TENCENT_SECRET_KEY || '').trim();

  try {
    if (provider !== 'tencent' || !secretId || !secretKey) {
      return {
        ok: false,
        code: 'ASR_NOT_CONFIGURED',
        provider: 'unconfigured',
        fallbackToText: true,
        error: '云端语音识别服务未配置，请启用微信同声传译插件或直接使用文字输入。',
      };
    }

    const dl = await cloud.downloadFile({ fileID: verifiedFileID });
    const audioBuf = dl?.fileContent;
    if (!audioBuf || audioBuf.length === 0) {
      return { ok: false, code: 'EMPTY_AUDIO', fallbackToText: true, error: '录音文件为空，请重新录制或使用文字输入' };
    }
    if (audioBuf.length > MAX_AUDIO_BYTES) {
      return { ok: false, code: 'AUDIO_TOO_LARGE', fallbackToText: true, error: '单次录音体积超过 3MB 上限，请缩短录音或使用文字输入' };
    }

    const rawFmt = (event.format || 'mp3').trim().toLowerCase();
    const voiceFormat = ALLOWED_FORMATS.has(rawFmt) ? rawFmt : 'mp3';
    const region = (process.env.TENCENT_ASR_REGION || 'ap-shanghai').trim();
    const engServiceType = (process.env.TENCENT_ASR_ENGINE_MODEL || '16k_zh').trim();

    const payload = JSON.stringify({
      EngSerViceType: engServiceType,
      SourceType: 1,
      VoiceFormat: voiceFormat,
      Data: audioBuf.toString('base64'),
      DataLen: audioBuf.length,
    });

    const host = 'asr.tencentcloudapi.com';
    const headers = signTencentCloudTC3({
      secretId,
      secretKey,
      service: 'asr',
      host,
      action: 'SentenceRecognition',
      version: '2019-06-14',
      region,
      payload,
      timestampSec: Math.floor(Date.now() / 1000),
    });

    const controller = new AbortController();
    const timeoutMs = Number(process.env.ASR_TIMEOUT_MS || 20000);
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let resp: Response;
    try {
      resp = await fetch(`https://${host}/`, {
        method: 'POST',
        headers,
        body: payload,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!resp.ok) {
      return {
        ok: false,
        code: 'ASR_HTTP_ERROR',
        fallbackToText: true,
        error: `云端语音识别请求失败（HTTP ${resp.status}），请改用文字输入`,
      };
    }

    const body = (await resp.json()) as {
      Response?: { Result?: string; Error?: { Code?: string; Message?: string } };
    };
    if (body?.Response?.Error) {
      return {
        ok: false,
        code: body.Response.Error.Code || 'ASR_PROVIDER_ERROR',
        fallbackToText: true,
        error: '云端语音识别返回错误，请改用文字输入',
      };
    }

    const text = (body?.Response?.Result || '').trim();
    return {
      ok: true,
      provider: 'tencent_asr',
      text,
    };
  } catch {
    return {
      ok: false,
      code: 'ASR_RUNTIME_ERROR',
      fallbackToText: true,
      error: '云端语音识别暂时不可用，请改用文字输入',
    };
  } finally {
    // Only delete verified user-owned temp file
    try {
      await cloud.deleteFile({ fileList: [verifiedFileID] });
    } catch {
      console.warn('[speechToText] temp audio cleanup skipped');
    }
  }
}
