import { CLOUD_ENV_ID, ENABLE_DEV_MOCK } from './services/apiClient';
import { privacyService } from './services/privacyService';
import { getSafeAreaMetrics, type SafeAreaMetrics } from './utils/systemInfo';

App<{
  globalData: {
    safeArea: SafeAreaMetrics | null;
    isDark: boolean;
    cloudReady: boolean;
  };
}>({
  globalData: {
    safeArea: null,
    isDark: false,
    cloudReady: false,
  },

  onLaunch() {
    privacyService.init();

    if (!ENABLE_DEV_MOCK && CLOUD_ENV_ID && typeof wx !== 'undefined' && wx.cloud) {
      wx.cloud.init({
        env: CLOUD_ENV_ID,
        traceUser: true,
      });
      this.globalData.cloudReady = true;
    }

    this.globalData.safeArea = getSafeAreaMetrics();
    const appBase = wx.getAppBaseInfo ? wx.getAppBaseInfo() : { theme: 'light' };
    this.globalData.isDark = appBase.theme === 'dark';

    wx.onThemeChange((res) => {
      this.globalData.isDark = res.theme === 'dark';
    });
  },
});
