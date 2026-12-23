import { apiClient } from '../../services/apiClient';
import { createSpeechProvider, type ISpeechProvider } from '../../services/speechProvider';
import { appStore } from '../../stores/appStore';
import type { ParseHealthResult } from '../../shared/schema/types';

Component({
  data: {
    open: false,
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
      '昨晚十二点半睡的，早上八点起床',
    ],
  },
  lifetimes: {
    attached() {
      const provider = createSpeechProvider();
      (this as any)._speech = provider;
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
    onClose() {
      appStore.openVoiceSheet(false);
      this.setData({ open: false, recording: false, parseResult: null, durationSec: 0 });
    },
    onTextInput(e: WechatMiniprogram.Input) {
      this.setData({ inputText: e.detail.value });
    },
    onUseExample(e: WechatMiniprogram.TouchEvent) {
      const txt = e.currentTarget.dataset.text as string;
      this.setData({ inputText: txt });
      this.onParseText();
    },
    onTouchStart(e: WechatMiniprogram.TouchEvent) {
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
    startRecording() {
      const speech = (this as any)._speech as ISpeechProvider;
      this.setData({ recording: true, cancelReady: false, durationSec: 0, statusTip: '正在聆听…上滑取消' });
      (this as any)._timer = setInterval(() => {
        this.setData({ durationSec: this.data.durationSec + 1 });
      }, 1000);
      speech.start({
        onPartialResult: (text) => this.setData({ inputText: text }),
        onFinalResult: (text) => {
          this.setData({ inputText: text, statusTip: '识别完成，正在结构化解析' });
          if (text.trim()) this.onParseText();
        },
        onError: (reason) => {
          clearInterval((this as any)._timer);
          this.setData({ recording: false, statusTip: reason });
        },
      });
    },
    async onParseText() {
      if (!this.data.inputText.trim()) return;
      const res = await apiClient.parseInput(this.data.inputText);
      this.setData({ parseResult: res });
    },
    onConfirmed() {
      this.setData({ inputText: '', parseResult: null });
      appStore.openVoiceSheet(false);
      appStore.emit();
      wx.showToast({ title: '已确认保存', icon: 'success' });
    },
  },
});
