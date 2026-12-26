import { describe, expect, it } from 'vitest';
import { main as recognizeImageMain } from '../../cloudfunctions/recognizeImage/src/index';
import { main as speechToTextMain } from '../../cloudfunctions/speechToText/src/index';

describe('Deprecated MVP cloud functions (recognizeImage & speechToText)', () => {
  it('keeps recognizeImage cleanly disabled in v1.0 MVP without returning fake data', async () => {
    const res = await recognizeImageMain();
    expect(res.ok).toBe(false);
    expect(res.code).toBe('FEATURE_DISABLED');
  });

  it('keeps speechToText cleanly disabled in v1.0 MVP (WechatSI + text fallback only)', async () => {
    const res = await speechToTextMain();
    expect(res.ok).toBe(false);
    expect(res.code).toBe('FEATURE_DISABLED');
    expect(res.fallbackToText).toBe(true);
  });
});
