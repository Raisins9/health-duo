/**
 * 微信订阅消息真实封装：
 * 严格遵守微信授权机制；未配置模板或用户拒绝时，降级为小程序内待办提醒，绝不伪造已发送状态。
 */
export const SUBSCRIBE_TEMPLATE_IDS = {
  reviewReminder: '', // 在微信公众平台申请后填入
};

export function requestReviewReminderSubscription(): Promise<{
  authorized: boolean;
  channel: 'subscribe_message' | 'in_app_todo';
  message: string;
}> {
  const tmplId = SUBSCRIBE_TEMPLATE_IDS.reviewReminder;
  if (!tmplId || typeof wx === 'undefined' || !wx.requestSubscribeMessage) {
    return Promise.resolve({
      authorized: false,
      channel: 'in_app_todo',
      message: '尚未配置订阅消息模板，已为你保存为小程序内温和待办提醒。',
    });
  }

  return new Promise((resolve) => {
    wx.requestSubscribeMessage({
      tmplIds: [tmplId],
      success: (res) => {
        const status = (res as Record<string, string>)[tmplId];
        if (status === 'accept') {
          resolve({
            authorized: true,
            channel: 'subscribe_message',
            message: '已取得一次微信订阅授权，到期后按规则提醒。',
          });
        } else {
          resolve({
            authorized: false,
            channel: 'in_app_todo',
            message: '未开启微信通知，已改为小程序内温和待办提醒。',
          });
        }
      },
      fail: () => {
        resolve({
          authorized: false,
          channel: 'in_app_todo',
          message: '订阅授权暂不可用，已改为小程序内温和待办提醒。',
        });
      },
    });
  });
}
