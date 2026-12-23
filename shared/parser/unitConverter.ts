export function roundTo(value: number, decimals: number = 1): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function convertWeightToKg(value: number, unit: string): { valueKg: number; originalUnit: string } {
  const u = unit.trim().toLowerCase();
  if (u === '斤' || u === '市斤') {
    return { valueKg: roundTo(value * 0.5, 2), originalUnit: '斤' };
  }
  if (u === '磅' || u === 'lb' || u === 'lbs') {
    return { valueKg: roundTo(value * 0.453592, 2), originalUnit: 'lb' };
  }
  if (u === 'g' || u === '克') {
    return { valueKg: roundTo(value / 1000, 2), originalUnit: 'g' };
  }
  return { valueKg: roundTo(value, 2), originalUnit: 'kg' };
}

export function convertVolumeToMl(value: number, unit: string): { valueMl: number; originalUnit: string } {
  const u = unit.trim().toLowerCase();
  if (u === 'l' || u === '升' || u === '公升') {
    return { valueMl: Math.round(value * 1000), originalUnit: 'L' };
  }
  if (u === '杯') {
    return { valueMl: Math.round(value * 250), originalUnit: '杯' };
  }
  return { valueMl: Math.round(value), originalUnit: 'ml' };
}

export function inferWeightUnitAmbiguity(value: number, hasExplicitUnit: boolean): {
  valueKg: number;
  confidence: number;
  needsConfirmation: boolean;
  ambiguityQuestion?: string;
  ambiguityUnitOptions?: string[];
} {
  if (hasExplicitUnit) {
    return { valueKg: roundTo(value, 2), confidence: 0.96, needsConfirmation: true };
  }
  // Ambiguous weight range without explicit unit: 80~140 could be kg (tall/heavy adult) or 斤 (40~70kg partner)
  if (value >= 80 && value <= 139.9) {
    return {
      valueKg: roundTo(value, 2),
      confidence: 0.62,
      needsConfirmation: true,
      ambiguityQuestion: `未注明单位，${value} 是「公斤 (kg)」还是「斤 (${roundTo(value * 0.5, 1)} kg)」？`,
      ambiguityUnitOptions: ['kg', '斤'],
    };
  }
  // > 140 without unit is very likely 斤 in Chinese everyday speech
  if (value >= 140 && value <= 320) {
    return {
      valueKg: roundTo(value * 0.5, 2),
      confidence: 0.68,
      needsConfirmation: true,
      ambiguityQuestion: `未注明单位，已按「斤」换算为 ${roundTo(value * 0.5, 2)} kg，请确认单位是否正确`,
      ambiguityUnitOptions: ['斤', 'kg'],
    };
  }
  return {
    valueKg: roundTo(value, 2),
    confidence: 0.8,
    needsConfirmation: true,
  };
}

export function formatMinutesAsHourMin(minutes: number | null): string {
  if (minutes === null || Number.isNaN(minutes)) return '未记录';
  const total = Math.round(minutes);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} 分钟`;
  if (m === 0) return `${h} 小时`;
  return `${h} 小时 ${m} 分`;
}
