import { privacyService } from '../../services/privacyService';

Component({
  options: {
    styleIsolation: 'apply-shared',
  },
  data: {
    visible: false,
  },
  lifetimes: {
    attached() {
      privacyService.init();
      this.setData({ visible: privacyService.visible });
      (this as any)._unsub = privacyService.subscribe((visible) => {
        this.setData({ visible });
      });
    },
    detached() {
      (this as any)._unsub?.();
    },
  },
  methods: {
    noop() {},
    onOpenContract() {
      privacyService.openPrivacyContract();
    },
    onAgree() {
      privacyService.agree('privacy-agree-btn');
    },
    onDisagree() {
      privacyService.disagree();
      wx.showToast({ title: '未同意隐私指引，相关功能将受限', icon: 'none' });
    },
  },
});
