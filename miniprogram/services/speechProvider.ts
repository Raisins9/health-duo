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
 * 1. 优先尝试微信官方「同声传译」插件（WechatSI）。
 * 运行时动态检测 requirePlugin，避免未开通插件的测试号在编译阶段报错。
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
      callbacks.onError?.('当前环境未开通微信同声传译插件', false);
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
      callbacks.onError?.(res.msg ?? '语音识别失败，已切换为文字输入', denied);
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
 * 2. 降级方案：使用微信原生录音管理器 RecorderManager + speechToText 云函数（腾讯云 ASR）。
 */
export class CloudAsrSpeechProvider implements ISpeechProvider {
  readonly name = 'cloud_asr';
  private recorder: WechatMiniprogram.RecorderManager | null = null;
  private canceled = false;

  constructor() {
    try {
      if (typeof wx !== 'undefined' && wx.getRecorderManager) {
        this.recorder = wx.getRecorderManager();
      }
    } catch {
      this.recorder = null;
    }
  }

  isAvailable(): boolean {
    return Boolean(this.recorder);
  }

  start(callbacks: SpeechCallbacks): void {
    if (!this.recorder) {
      callbacks.onError?.('当前设备不支持录音，请使用文字输入', false);
      return;
    }
    this.canceled = false;
    wx.authorize({
      scope: 'scope.record',
      success: () => {
        this.recorder!.onStart(() => callbacks.onStart?.());
        this.recorder!.onStop(async (res) => {
          if (this.canceled) return;
          if (!wx.cloud) {
            callbacks.onError?.('未开启云开发 ASR，请直接输入文字或配置 WechatSI 插件', false);
            return;
          }
          try {
            const up = await wx.cloud.uploadFile({
              cloudPath: `tmp_audio/${Date.now()}.mp3`,
              filePath: res.tempFilePath,
            });
            const fnRes = await wx.cloud.callFunction({
              name: 'speechToText',
              data: { fileID: up.fileID },
            });
            const payload = fnRes.result as { text?: string; fallbackToText?: boolean; message?: string };
            if (payload.fallbackToText || !payload.text) {
              callbacks.onError?.(payload.message ?? '云端 ASR 未配置，请使用文字输入', false);
            } else {
              callbacks.onFinalResult?.(payload.text);
            }
          } catch {
            callbacks.onError?.('语音上传识别失败，请改用文字输入', false);
          }
        });
        this.recorder!.start({
          duration: 60000,
          sampleRate: 16000,
          numberOfChannels: 1,
          encodeBitRate: 48000,
          format: 'mp3',
        });
      },
      fail: () => {
        callbacks.onError?.('未获得麦克风权限，已无缝切换为文字输入', true);
      },
    });
  }

  stop(): void {
    this.recorder?.stop();
  }

  cancel(): void {
    this.canceled = true;
    this.recorder?.stop();
  }
}

export function createSpeechProvider(): ISpeechProvider {
  const si = new WechatSISpeechProvider();
  if (si.isAvailable()) return si;
  return new CloudAsrSpeechProvider();
}
