import cloud from 'wx-server-sdk';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });

/**
 * 语音转文字云函数（WechatSI 插件不可用时的可替换云端 ASR 适配器）。
 * 安全原则：识别完成后在 finally 中立即删除临时云存储音频文件，默认不长期留存录音。
 */
export async function main(event: { fileID?: string; format?: string }) {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, error: '未登录' };
  if (!event.fileID) return { ok: false, error: '缺少临时音频 fileID' };

  const provider = process.env.ASR_PROVIDER || 'mock';
  try {
    if (provider === 'mock' || !process.env.TENCENT_SECRET_ID || !process.env.TENCENT_SECRET_KEY) {
      return {
        ok: true,
        provider: 'mock',
        text: '',
        fallbackToText: true,
        message: '未配置云端 ASR 密钥，请在云函数环境变量配置 TENCENT_SECRET_ID/KEY 或启用微信同声传译插件。',
      };
    }

    // Production hook: download buffer with cloud.downloadFile({ fileID }) and call Tencent Cloud ASR SentenceRecognition.
    return {
      ok: true,
      provider: 'tencent_asr',
      text: '',
      message: '已预留腾讯云 ASR 接入点（详见 docs/DEPLOYMENT.md）。',
    };
  } finally {
    // Always delete temporary audio file after recognition attempt
    try {
      await cloud.deleteFile({ fileList: [event.fileID] });
    } catch {
      console.warn('[speechToText] temp audio cleanup skipped');
    }
  }
}
