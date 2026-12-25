import { apiClient } from '../../services/apiClient';
import {
  applyCandidateNumericEdit,
  getCandidateEditableNumber,
  removeCandidateAt,
  resolveWeightUnitDisambiguation,
} from '../../shared/parser/candidateEditor';
import { validateParsedCandidate } from '../../shared/validation/recordValidator';
import type { ParseHealthResult, ParsedFieldCandidate } from '../../shared/schema/types';

interface EditableCandidateView extends ParsedFieldCandidate {
  editableNumber: string;
  isNumericEditable: boolean;
  editUnitHint: string;
  selectedUnit: string;
}

function buildEditableList(candidates: ParsedFieldCandidate[] = []): EditableCandidateView[] {
  return candidates.map((c) => {
    const editableNum = getCandidateEditableNumber(c);
    const hasAmbiguity = Boolean(c.ambiguityUnitOptions && c.ambiguityUnitOptions.length > 0);
    const defaultUnit =
      hasAmbiguity && typeof c.ambiguityOriginalValue === 'number' && typeof c.value === 'number'
        ? Math.abs(c.value - c.ambiguityOriginalValue * 0.5) < 0.05
          ? '斤'
          : 'kg'
        : c.unit;
    return {
      ...c,
      editableNumber: editableNum ?? '',
      isNumericEditable: editableNum !== null,
      editUnitHint: c.metricType === 'sleep' ? '分钟' : c.unit,
      selectedUnit: defaultUnit,
    };
  });
}

Component({
  options: {
    styleIsolation: 'apply-shared',
  },
  properties: {
    result: { type: Object, value: {} },
  },
  data: {
    editableCandidates: [] as EditableCandidateView[],
    saving: false,
  },
  observers: {
    result(res: ParseHealthResult | null) {
      this.setData({
        editableCandidates: buildEditableList(res?.candidates ?? []),
        saving: false,
      });
    },
  },
  methods: {
    onRemoveCandidate(e: WechatMiniprogram.TouchEvent) {
      const idx = Number(e.currentTarget.dataset.idx);
      const next = removeCandidateAt(this.data.editableCandidates, idx) as EditableCandidateView[];
      this.setData({ editableCandidates: next });
      if (next.length === 0) {
        this.triggerEvent('cleared');
      }
    },
    onEditNumericValue(e: WechatMiniprogram.Input) {
      const idx = Number(e.currentTarget.dataset.idx);
      const rawVal = e.detail.value;
      const list = [...this.data.editableCandidates];
      const cur = list[idx];
      if (!cur) return;
      const updated = applyCandidateNumericEdit(cur, rawVal);
      list[idx] = {
        ...cur,
        ...updated,
        editableNumber: rawVal,
      };
      this.setData({ editableCandidates: list });
    },
    onSelectUnit(e: WechatMiniprogram.TouchEvent) {
      const idx = Number(e.currentTarget.dataset.idx);
      const unit = e.currentTarget.dataset.unit as 'kg' | '斤';
      if (unit !== 'kg' && unit !== '斤') return;
      const list = [...this.data.editableCandidates];
      const cur = list[idx];
      if (!cur) return;
      const updated = resolveWeightUnitDisambiguation(cur, unit);
      list[idx] = {
        ...cur,
        ...updated,
        editableNumber: String(updated.value),
        selectedUnit: unit,
      };
      this.setData({ editableCandidates: list });
    },
    async onConfirmAll() {
      const res = this.data.result as ParseHealthResult;
      const list = this.data.editableCandidates;
      if (!res || !list.length || res.unauthorizedBlocked || this.data.saving) return;

      for (const item of list) {
        if (item.isNumericEditable && !item.editableNumber.trim()) {
          wx.showToast({ title: `请填写「${item.label}」有效数值`, icon: 'none' });
          return;
        }
        const check = validateParsedCandidate(item);
        if (!check.valid) {
          const errMsg = check.issues.find((i) => i.severity === 'error')?.message ?? `「${item.label}」数值超出合理范围`;
          wx.showToast({ title: errMsg, icon: 'none' });
          return;
        }
      }

      this.setData({ saving: true });
      try {
        const cleanCandidates: ParsedFieldCandidate[] = list.map((item) => {
          const { editableNumber: _e, isNumericEditable: _n, editUnitHint: _h, selectedUnit: _s, ...cand } = item;
          return cand;
        });
        const saved = await apiClient.commitCandidates(cleanCandidates, res.rawText);
        if (!saved.ok && saved.errors?.length) {
          this.setData({ saving: false });
          wx.showToast({ title: saved.errors[0], icon: 'none' });
          return;
        }
        this.setData({ saving: false });
        this.triggerEvent('saved');
      } catch (err: any) {
        this.setData({ saving: false });
        wx.showToast({ title: err?.message ?? '保存失败，请重试', icon: 'none' });
      }
    },
  },
});
