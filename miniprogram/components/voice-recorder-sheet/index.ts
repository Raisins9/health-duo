import { apiClient } from '../../services/apiClient';
import { createSpeechProvider, type ISpeechProvider } from '../../services/speechProvider';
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
    statusTip: '按住说话 · 松开结束 · 上滑取消，或直接输入文字',
    parseResult: null as ParseHealthResult | null,
    examples: [
      '今天体重九十六点三公斤',
      '今天走了八千三百步，喝水两升',
      '今天练背四十五分钟，椭圆机二十分钟',
      '昨晚十一点睡的，早上七点起床',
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
          ? '按住说话（微信同声传译）· 松开结束 · 上滑取消，或直接输入文字'
          : '可直接输入文字或点击示例快速记录（开通微信同声传译插件后自动支持语音）',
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
      if (!this.data.speechAvailable) return;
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
      if (!this.data.recording) return;
      const speech = (this as any)._speech as ISpeechProvider;
      clearInterval((this as any)._timer);
      speech.cancel();
      this.setData({ recording: false, cancelReady: false, durationSec: 0, statusTip: '录音已中断，请重试或直接输入文字' });
    },
    startRecording() {
      const speech = (this as any)._speech as ISpeechProvider;
      clearInterval((this as any)._timer);
      this.setData({ cancelReady: false, durationSec: 0, statusTip: '正在启动语音识别…' });
      speech.start({
        onStart: () => {
          clearInterval((this as any)._timer);
          this.setData({ recording: true, durationSec: 0, statusTip: '正在聆听…上滑取消' });
          (this as any)._timer = setInterval(() => {
            this.setData({ durationSec: this.data.durationSec + 1 });
          }, 1000);
        },
        onPartialResult: (text) => this.setData({ inputText: text }),
        onFinalResult: (text) => {
          clearInterval((this as any)._timer);
          this.setData({ recording: false, inputText: text, statusTip: '转写完成，正在规则解析' });
          if (text.trim()) this.onParseText('voice_rule');
        },
        onError: (reason, permissionDenied) => {
          clearInterval((this as any)._timer);
          this.setData({ recording: false, cancelReady: false, statusTip: reason });
          if (permissionDenied) {
            wx.showModal({
              title: '需要麦克风权限',
              content: '开启麦克风权限后可语音记录日常习惯，也可以直接输入文字记录。',
              confirmText: '去设置',
              cancelText: '用文字输入',
              success: (m) => {
                if (m.confirm) wx.openSetting({});
              },
            });
          }
        },
      });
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
