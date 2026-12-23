import { apiClient } from '../../services/apiClient';
import type { ParseHealthResult } from '../../shared/schema/types';

Component({
  properties: {
    result: { type: Object, value: {} },
  },
  methods: {
    async onConfirmAll() {
      const res = this.data.result as ParseHealthResult;
      if (!res || !res.candidates?.length || res.unauthorizedBlocked) return;
      await apiClient.commitCandidates(res.candidates, res.rawText);
      this.triggerEvent('saved');
    },
  },
});
