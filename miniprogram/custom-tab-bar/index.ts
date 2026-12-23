import { appStore } from '../stores/appStore';

Component({
  data: {
    selected: 0,
    tabs: [
      { pagePath: '/pages/today/index', text: '今日', icon: '○' },
      { pagePath: '/pages/trends/index', text: '趋势', icon: '╱' },
      { pagePath: '/pages/family/index', text: '我们', icon: '♡' },
      { pagePath: '/pages/profile/index', text: '我的', icon: '☺' },
    ],
  },
  methods: {
    onSwitchTab(e: WechatMiniprogram.TouchEvent) {
      const idx = Number(e.currentTarget.dataset.index);
      const path = e.currentTarget.dataset.path as string;
      this.setData({ selected: idx });
      appStore.setTab(idx);
      wx.switchTab({ url: path });
    },
    onOpenVoice() {
      wx.vibrateShort({ type: 'light' });
      appStore.openVoiceSheet(true);
    },
  },
});
