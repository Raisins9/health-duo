/**
 * 微信订阅消息真实封装（仅用于温和习惯与周报回顾提醒，非医疗通知）：
 * 严格遵守微信授权机制；未配置模板或用户拒绝时，降级为小程序内待办提醒，绝不伪造已发送状态。
 */
export const SUBSCRIBE_TEMPLATE_IDS = {
  weeklyHabitReminder: '', // 在微信公众平台申请后按需填入
};

export function requestHabitReminderSubscription(): Promise<{
  authorized: boolean;
  channel: 'subscribe_message' | 'in_app_todo';
  message: string;
}> {
  const tmplId = SUBSCRIBE_TEMPLATE_IDS.weeklyHabitReminder;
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
            message: '已取得一次微信订阅授权，到期后温和提醒。',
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
