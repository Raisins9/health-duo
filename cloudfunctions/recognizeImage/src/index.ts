import cloud from 'wx-server-sdk';
import { validateImageExtraction } from '@shared/parser/imageExtractionValidator';
import type { ImageScreenshotType, RawImageMetricBlock } from '@shared/schema/types';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });

/**
 * 多模态截图识别云函数：
 * 1) 经过 validateImageExtraction 拦截全年/7日平均值与热量目标混淆；
 * 2) finally 中强制删除云存储临时图片副本。
 */
export async function main(event: {
  fileID?: string;
  imageType: ImageScreenshotType;
  localDate: string;
  mockBlocks?: RawImageMetricBlock[];
}) {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, error: '未登录' };

  try {
    const blocks = event.mockBlocks ?? [];
    const validation = validateImageExtraction({
      imageType: event.imageType,
      localDate: event.localDate,
      blocks,
    });
    return { ok: true, validation };
  } finally {
    if (event.fileID) {
      try {
        await cloud.deleteFile({ fileList: [event.fileID] });
      } catch {
        console.warn('[recognizeImage] temp image cleanup skipped');
      }
    }
  }
}
