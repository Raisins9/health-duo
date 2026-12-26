/**
 * 已在最基本版（v1.0 MVP）停用：不部署、不调用截图 AI 视觉识别。
 */
export async function main() {
  return {
    ok: false,
    code: 'FEATURE_DISABLED',
    error: '最基本版已下线截图 AI 识别功能，请使用语音或文字快捷记录。',
  };
}
