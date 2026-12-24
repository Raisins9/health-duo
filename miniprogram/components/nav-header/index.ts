import { getSafeAreaMetrics } from '../../utils/systemInfo';

Component({
  options: {
    styleIsolation: 'apply-shared',
  },
  properties: {
    title: { type: String, value: '' },
    subtitle: { type: String, value: '' },
  },
  data: {
    statusBarHeight: 20,
    navBarHeight: 44,
    rightPadding: 96,
  },
  lifetimes: {
    attached() {
      const m = getSafeAreaMetrics();
      this.setData({
        statusBarHeight: m.statusBarHeight,
        navBarHeight: m.navBarHeight,
        rightPadding: m.capsuleWidth + m.capsuleRight + 12,
      });
    },
  },
});
