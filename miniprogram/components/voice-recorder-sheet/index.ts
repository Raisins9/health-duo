import { apiClient } from '../../services/apiClient';
import { KEYBOARD_VOICE_TIP, createSpeechProvider, type ISpeechProvider } from '../../services/speechProvider';
import { appStore } from '../../stores/appStore';
import type { ParseHealthResult } from '../../shared/schema/types';

Component({
  options: {
    styleIsolation: 'apply-shared',
  },
  data: {
    open: false,
    speechAvailable: false,
    recording: false,
    cancelReady: false,
    durationSec: 0,
    inputText: '',
    statusTip: KEYBOARD_VOICE_TIP,
    parseResult: null as ParseHealthResult | null,
    examples: [
      '昨晚十一点睡七点起',
      '体重95.8公斤喝水500毫升',
      '跑步30分钟',
      '今天走了八千三百步，喝水两升',
    ],
  },
  lifetimes: {
    attached() {
      const provider = createSpeechProvider();
      (this as any)._speech = provider;
      const speechAvailable = provider.isAvailable();
      this.setData({
        speechAvailable,
        statusTip: speechAvailable
          ? '按住下方按钮说话（微信同声传译），或直接点输入框用手机键盘自带语音'
          : KEYBOARD_VOICE_TIP,
      });
      (this as any)._unsub = appStore.subscribe(() => {
        if (this.data.open !== appStore.voiceSheetOpen) {
          this.setData({ open: appStore.voiceSheetOpen });
        }
      });
    },
    detached() {
      (this as any)._unsub?.();
      clearInterval((this as any)._timer);
    },
  },
  methods: {
    noop() {},
    onClose() {
      clearInterval((this as any)._timer);
      if (this.data.recording) {
        ((this as any)._speech as ISpeechProvider)?.cancel();
      }
      appStore.openVoiceSheet(false);
      this.setData({ open: false, recording: false, cancelReady: false, parseResult: null, durationSec: 0 });
    },
    onTextInput(e: WechatMiniprogram.Input) {
      this.setData({ inputText: e.detail.value });
    },
    onUseExample(e: WechatMiniprogram.TouchEvent) {
      const txt = e.currentTarget.dataset.text as string;
      this.setData({ inputText: txt });
      this.onParseText('text_rule');
    },
    onTouchStart(e: WechatMiniprogram.TouchEvent) {
      if (!this.data.speechAvailable) {
        this.setData({ statusTip: KEYBOARD_VOICE_TIP });
        return;
      }
      (this as any)._startY = e.touches?.[0]?.clientY ?? 0;
      this.startRecording();
    },
    onTouchMove(e: WechatMiniprogram.TouchEvent) {
      if (!this.data.recording) return;
      const curY = e.touches?.[0]?.clientY ?? 0;
      const cancelReady = (this as any)._startY - curY > 60;
      if (cancelReady !== this.data.cancelReady) {
        this.setData({
          cancelReady,
          statusTip: cancelReady ? '松开手指，取消本次录音' : '正在聆听…上滑取消',
        });
      }
    },
    onTouchEnd() {
      if (!this.data.recording) return;
      const speech = (this as any)._speech as ISpeechProvider;
      clearInterval((this as any)._timer);
      if (this.data.cancelReady) {
        speech.cancel();
        this.setData({ recording: false, cancelReady: false, durationSec: 0, statusTip: '已取消本次录音' });
        return;
      }
      speech.stop();
      this.setData({ recording: false, statusTip: '正在整理识别结果…' });
    },
    onTouchCancel() {
      const speech = (this as any)._speech as ISpeechProvider | undefined;
      clearInterval((this as any)._timer);
      if (this.data.recording || (this as any)._pendingStart) {
        (this as any)._pendingStart = false;
        speech?.cancel();
        this.setData({
          recording: false,
          cancelReady: false,
          durationSec: 0,
          statusTip: '录音已中断，请重试或直接用手机键盘自带语音输入',
        });
      }
    },
    startRecording() {
      const speech = (this as any)._speech as ISpeechProvider;
      clearInterval((this as any)._timer);
      (this as any)._pendingStart = true;
      this.setData({ cancelReady: false, durationSec: 0, statusTip: '正在启动语音识别…' });
      speech.start({
        onStart: () => {
          (this as any)._pendingStart = false;
          clearInterval((this as any)._timer);
          this.setData({ recording: true, durationSec: 0, statusTip: '正在聆听…上滑取消' });
          (this as any)._timer = setInterval(() => {
            const nextSec = this.data.durationSec + 1;
            if (nextSec >= 60) {
              clearInterval((this as any)._timer);
              speech.stop();
              this.setData({ recording: false, durationSec: 60, statusTip: '已达 60 秒上限，正在整理识别结果…' });
              return;
            }
            this.setData({ durationSec: nextSec });
          }, 1000);
        },
        onPartialResult: (text) => this.setData({ inputText: text }),
        onFinalResult: (text) => {
          (this as any)._pendingStart = false;
          clearInterval((this as any)._timer);
          this.setData({ recording: false, inputText: text, statusTip: '转写完成，正在规则解析' });
          if (text.trim()) this.onParseText('voice_rule');
        },
        onError: (reason, permissionDenied) => {
          (this as any)._pendingStart = false;
          clearInterval((this as any)._timer);
          this.setData({ recording: false, cancelReady: false, statusTip: reason });
          if (permissionDenied) {
            wx.showModal({
              title: '未开启小程序麦克风',
              content: '可以直接点输入框使用手机键盘自带语音说话（微信键盘/搜狗/讯飞），也可前往设置开启麦克风权限。',
              confirmText: '去设置',
              cancelText: '用键盘语音',
              success: (m) => {
                if (m.confirm) wx.openSetting({});
              },
            });
          }
        },
      });
    },
    onClearedResult() {
      this.setData({ parseResult: null });
    },
    async onParseText(arg?: 'text_rule' | 'voice_rule' | WechatMiniprogram.TouchEvent) {
      if (!this.data.inputText.trim()) return;
      const source: 'text_rule' | 'voice_rule' = arg === 'voice_rule' ? 'voice_rule' : 'text_rule';
      try {
        const res = await apiClient.parseInput(this.data.inputText, source);
        this.setData({ parseResult: res });
      } catch (err: any) {
        this.setData({ statusTip: err?.message ?? '解析失败，请检查云开发配置' });
      }
    },
    onConfirmed() {
      this.setData({ inputText: '', parseResult: null });
      appStore.markUndoAvailable(true);
      appStore.openVoiceSheet(false);
      appStore.emit();
      wx.showToast({ title: '已确认保存', icon: 'success' });
    },
  },
});
