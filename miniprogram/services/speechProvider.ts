import { buildUserTempCloudPath } from '../shared/utils/idempotency';
import { apiClient, isCloudConfigured } from './apiClient';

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
      callbacks.onError?.('当前环境未开通微信同声传译插件，请使用文字输入', false);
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
 * 安全约束：录音文件上传至用户隔离目录 tmp_audio/<publicUserId>/，识别完成后由云函数校验归属并立即删除。
 */
export class CloudAsrSpeechProvider implements ISpeechProvider {
  readonly name = 'cloud_asr';
  private recorder: WechatMiniprogram.RecorderManager | null = null;
  private canceled = false;
  private activeCallbacks: SpeechCallbacks | null = null;

  constructor() {
    try {
      if (typeof wx !== 'undefined' && wx.getRecorderManager) {
        this.recorder = wx.getRecorderManager();
        this.bindRecorderEvents();
      }
    } catch {
      this.recorder = null;
    }
  }

  private bindRecorderEvents(): void {
    if (!this.recorder) return;
    this.recorder.onStart(() => {
      this.activeCallbacks?.onStart?.();
    });
    if (typeof (this.recorder as any).onError === 'function') {
      (this.recorder as any).onError((err: { errMsg?: string }) => {
        const denied = String(err?.errMsg ?? '').includes('auth');
        this.activeCallbacks?.onError?.('录音失败，已切换为文字输入', denied);
      });
    }
    this.recorder.onStop(async (res) => {
      const cbs = this.activeCallbacks;
      if (this.canceled || !cbs) return;
      if (!isCloudConfigured()) {
        cbs.onError?.('未配置云开发 ASR 与 WechatSI 插件，请直接使用文字输入', false);
        return;
      }
      try {
        const user = apiClient.getCachedUser() ?? (await apiClient.ensureAuth());
        const cloudPath = buildUserTempCloudPath(user.userId, 'tmp_audio', 'mp3');
        const up = await wx.cloud.uploadFile({
          cloudPath,
          filePath: res.tempFilePath,
        });
        const fnRes = await wx.cloud.callFunction({
          name: 'speechToText',
          data: { fileID: up.fileID, format: 'mp3' },
        });
        const payload = fnRes.result as unknown as {
          ok?: boolean;
          text?: string;
          fallbackToText?: boolean;
          error?: string;
          message?: string;
        };
        if (!payload?.ok || payload.fallbackToText || !payload.text) {
          cbs.onError?.(payload?.error ?? payload?.message ?? '云端 ASR 未配置，请改用文字输入', false);
        } else {
          cbs.onFinalResult?.(payload.text);
        }
      } catch {
        cbs.onError?.('语音上传识别失败，请改用文字输入', false);
      }
    });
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
    this.activeCallbacks = callbacks;
    wx.authorize({
      scope: 'scope.record',
      success: () => {
        this.recorder!.start({
          duration: 60000,
          sampleRate: 16000,
          numberOfChannels: 1,
          encodeBitRate: 48000,
          format: 'mp3',
        });
      },
      fail: () => {
        callbacks.onError?.('未获得麦克风权限，可在设置中开启或直接使用文字输入', true);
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
