import { apiClient } from '../../services/apiClient';
import type { ParseHealthResult } from '../../shared/schema/types';

Component({
  options: {
    styleIsolation: 'apply-shared',
  },
  properties: {
    result: { type: Object, value: {} },
  },
  methods: {
    async onConfirmAll() {
      const res = this.data.result as ParseHealthResult;
      if (!res || !res.candidates?.length || res.unauthorizedBlocked) return;
      try {
        const saved = await apiClient.commitCandidates(res.candidates, res.rawText);
        if (!saved.ok && saved.errors?.length) {
          wx.showToast({ title: saved.errors[0], icon: 'none' });
          return;
        }
        this.triggerEvent('saved');
      } catch (err: any) {
        wx.showToast({ title: err?.message ?? '保存失败，请重试', icon: 'none' });
      }
    },
  },
});
