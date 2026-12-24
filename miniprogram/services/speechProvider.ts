export interface SpeechCallbacks {
  onStart?: () => void;
  onPartialResult?: (text: string) => void;
  onFinalResult?: (text: string) => void;
  onError?: (reason: string, permissionDenied: boolean) => void;
}

export interface ISpeechProvider {
  readonly name: string;
  isAvailable(): boolean;
  start(callbacks: SpeechCallbacks): void;
  stop(): void;
  cancel(): void;
}

export const KEYBOARD_VOICE_TIP =
  '点开输入框即可使用手机键盘自带语音说话（微信键盘 / 搜狗 / 讯飞输入法），零成本即刻记录';

function isPermissionDeniedError(res?: { retcode?: number; msg?: string }): boolean {
  const msg = String(res?.msg ?? '').toLowerCase();
  return (
    res?.retcode === -30001 ||
    res?.retcode === -30002 ||
    msg.includes('auth') ||
    msg.includes('deny') ||
    msg.includes('permission') ||
    msg.includes('authorize')
  );
}

/**
 * 1. 可选增强：微信官方免费「同声传译」插件（WechatSI）。
 * 运行时动态检测 requirePlugin，未开通插件时静默回退至键盘语音引导，不报错、不阻断编译。
 */
export class WechatSISpeechProvider implements ISpeechProvider {
  readonly name = 'wechat_si';
  private manager: any = null;
  private canceled = false;

  constructor() {
    try {
      const rp = (globalThis as any).requirePlugin;
      if (typeof rp === 'function') {
        const plugin = rp('WechatSI');
        if (plugin?.getRecordRecognitionManager) {
          this.manager = plugin.getRecordRecognitionManager();
        }
      }
    } catch {
      this.manager = null;
    }
  }

  isAvailable(): boolean {
    return Boolean(this.manager);
  }

  start(callbacks: SpeechCallbacks): void {
    if (!this.manager) {
      callbacks.onError?.(KEYBOARD_VOICE_TIP, false);
      return;
    }
    this.canceled = false;

    const launchManager = () => {
      if (this.canceled) return;
      this.manager.onStart = () => callbacks.onStart?.();
      this.manager.onRecognize = (res: { result?: string }) => {
        if (!this.canceled && res.result) callbacks.onPartialResult?.(res.result);
      };
      this.manager.onStop = (res: { result?: string }) => {
        if (!this.canceled) callbacks.onFinalResult?.(res.result ?? '');
      };
      this.manager.onError = (res: { retcode?: number; msg?: string }) => {
        const denied = isPermissionDeniedError(res);
        callbacks.onError?.(
          denied
            ? '未获得小程序麦克风权限，可直接点输入框用手机键盘自带语音说话（微信键盘/搜狗/讯飞）'
            : '语音识别暂未成功，请直接用手机键盘语音或文字输入',
          denied,
        );
      };
      try {
        this.manager.start({ lang: 'zh_CN', duration: 60000 });
      } catch {
        callbacks.onError?.('语音识别启动失败，请直接用手机键盘语音或文字输入', false);
      }
    };

    if (typeof wx !== 'undefined' && typeof wx.authorize === 'function') {
      wx.authorize({
        scope: 'scope.record',
        success: () => launchManager(),
        fail: () => {
          callbacks.onError?.(
            '未获得小程序麦克风权限，可直接点输入框用手机键盘自带语音说话（微信键盘/搜狗/讯飞）',
            true,
          );
        },
      });
      return;
    }

    launchManager();
  }

  stop(): void {
    try {
      this.manager?.stop();
    } catch {
      // ignore stop errors when not actively recording
    }
  }

  cancel(): void {
    this.canceled = true;
    try {
      this.manager?.stop();
    } catch {
      // ignore cancel errors when not actively recording
    }
  }
}

/**
 * 2. 默认兜底（零成本、免配置）：引导用户直接使用手机键盘自带语音输入（微信键盘/搜狗/讯飞）或文字输入。
 */
export class TextFallbackSpeechProvider implements ISpeechProvider {
  readonly name = 'keyboard_voice_fallback';

  isAvailable(): boolean {
    return false;
  }

  start(callbacks: SpeechCallbacks): void {
    callbacks.onError?.(KEYBOARD_VOICE_TIP, false);
  }

  stop(): void {}

  cancel(): void {}
}

export function createSpeechProvider(): ISpeechProvider {
  const si = new WechatSISpeechProvider();
  if (si.isAvailable()) return si;
  return new TextFallbackSpeechProvider();
}
