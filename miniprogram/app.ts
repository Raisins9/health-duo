import { CLOUD_ENV_ID, USE_MOCK } from './services/apiClient';
import { getSafeAreaMetrics, type SafeAreaMetrics } from './utils/systemInfo';

App<{
  globalData: {
    safeArea: SafeAreaMetrics | null;
    isDark: boolean;
    useMock: boolean;
  };
}>({
  globalData: {
    safeArea: null,
    isDark: false,
    useMock: USE_MOCK,
  },

  onLaunch() {
    if (!USE_MOCK && CLOUD_ENV_ID && wx.cloud) {
      wx.cloud.init({
        env: CLOUD_ENV_ID,
        traceUser: true,
      });
    }
    this.globalData.safeArea = getSafeAreaMetrics();
    const appBase = wx.getAppBaseInfo ? wx.getAppBaseInfo() : { theme: 'light' };
    this.globalData.isDark = appBase.theme === 'dark';

    wx.onThemeChange((res) => {
      this.globalData.isDark = res.theme === 'dark';
    });
  },
});
