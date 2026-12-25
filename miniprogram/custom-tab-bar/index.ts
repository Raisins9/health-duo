import { privacyService } from '../services/privacyService';
import { appStore } from '../stores/appStore';

Component({
  options: {
    styleIsolation: 'apply-shared',
  },
  data: {
    selected: 0,
    hidden: false,
    tabs: [
      { pagePath: '/pages/today/index', text: '今日', icon: '○' },
      { pagePath: '/pages/trends/index', text: '趋势', icon: '╱' },
      { pagePath: '/pages/family/index', text: '我们', icon: '♡' },
      { pagePath: '/pages/profile/index', text: '我的', icon: '☺' },
    ],
  },
  lifetimes: {
    attached() {
      const syncHidden = () => {
        const nextHidden = appStore.isAnyOverlayOpen();
        if (this.data.hidden !== nextHidden) {
          this.setData({ hidden: nextHidden });
        }
      };
      syncHidden();
      (this as any)._unsubStore = appStore.subscribe(syncHidden);
      (this as any)._unsubPrivacy = privacyService.subscribe(syncHidden);
    },
    detached() {
      (this as any)._unsubStore?.();
      (this as any)._unsubPrivacy?.();
    },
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
