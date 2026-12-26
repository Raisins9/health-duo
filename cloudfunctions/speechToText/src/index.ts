/**
 * 已在最基本版（v1.0 MVP）停用：语音输入仅使用微信免费「同声传译」插件（WechatSI）与文字输入兜底，无需腾讯云 ASR 密钥。
 */
export async function main() {
  return {
    ok: false,
    code: 'FEATURE_DISABLED',
    fallbackToText: true,
    error: '最基本版仅使用微信同声传译插件与文字输入，无需部署云端 ASR。',
  };
}
