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

/**
 * 1. 优先使用微信官方免费「同声传译」插件（WechatSI）。
 * 运行时动态检测 requirePlugin，避免未开通插件时在编译阶段阻断构建。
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
      callbacks.onError?.('当前环境未启用微信同声传译插件，请直接使用文字输入', false);
      return;
    }
    this.canceled = false;
    this.manager.onStart = () => callbacks.onStart?.();
    this.manager.onRecognize = (res: { result?: string }) => {
      if (!this.canceled && res.result) callbacks.onPartialResult?.(res.result);
    };
    this.manager.onStop = (res: { result?: string }) => {
      if (!this.canceled) callbacks.onFinalResult?.(res.result ?? '');
    };
    this.manager.onError = (res: { retcode?: number; msg?: string }) => {
      const denied = String(res.msg ?? '').includes('auth') || res.retcode === -30001;
      callbacks.onError?.(
        denied ? '未获得麦克风权限，可在设置中开启或直接使用文字输入' : res.msg ?? '语音识别失败，已切换为文字输入',
        denied,
      );
    };
    this.manager.start({ lang: 'zh_CN', duration: 60000 });
  }

  stop(): void {
    this.manager?.stop();
  }

  cancel(): void {
    this.canceled = true;
    this.manager?.stop();
  }
}

/**
 * 2. 零成本文字兜底（当 WechatSI 插件尚未在微信公众平台开通时自动启用，不依赖腾讯云 ASR 密钥）。
 */
export class TextFallbackSpeechProvider implements ISpeechProvider {
  readonly name = 'text_fallback';

  isAvailable(): boolean {
    return false;
  }

  start(callbacks: SpeechCallbacks): void {
    callbacks.onError?.('当前未启用微信同声传译插件，请直接输入文字记录', false);
  }

  stop(): void {}

  cancel(): void {}
}

export function createSpeechProvider(): ISpeechProvider {
  const si = new WechatSISpeechProvider();
  if (si.isAvailable()) return si;
  return new TextFallbackSpeechProvider();
}
