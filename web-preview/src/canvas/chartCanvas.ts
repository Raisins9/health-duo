import type { TrendDataPoint } from '@shared/schema/types';

export interface ChartOptions {
  points: TrendDataPoint[];
  color: string;
  maColor?: string;
  showMa7?: boolean;
  mode?: 'line' | 'bar';
  isDark: boolean;
  compact?: boolean;
  unit?: string;
  highlightIndex?: number | null;
}

export function drawTrendChart(canvas: HTMLCanvasElement, opts: ChartOptions): {
  xPositions: number[];
  padLeft: number;
  innerWidth: number;
} {
  const ctx = canvas.getContext('2d');
  if (!ctx) return { xPositions: [], padLeft: 0, innerWidth: 0 };

  const cssWidth = Math.max(120, Math.round(canvas.clientWidth || 300));
  const cssHeight = Math.max(68, Math.round(canvas.clientHeight || (opts.compact ? 76 : 196)));
  const dpr = window.devicePixelRatio || 2;
  canvas.width = cssWidth * dpr;
  canvas.height = cssHeight * dpr;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, cssWidth, cssHeight);

  const pts = opts.points;
  const textColor = opts.isDark ? '#96A59E' : '#74827B';
  const gridColor = opts.isDark ? 'rgba(238,243,240,0.08)' : 'rgba(24,37,33,0.07)';
  const validValues = pts.map((p) => p.value).filter((v): v is number => v !== null && v !== undefined);

  if (validValues.length === 0) {
    ctx.fillStyle = textColor;
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('暂无有效采样（缺失不视作 0）', cssWidth / 2, cssHeight / 2);
    return { xPositions: [], padLeft: 0, innerWidth: 0 };
  }

  const pad = opts.compact
    ? { t: 8, r: 6, b: 8, l: 6 }
    : { t: 18, r: 12, b: 26, l: 42 };
  const iw = cssWidth - pad.l - pad.r;
  const ih = cssHeight - pad.t - pad.b;

  const rawMin = Math.min(...validValues);
  const rawMax = Math.max(...validValues);
  const isBar = opts.mode === 'bar';
  const minVal = isBar ? 0 : rawMin - Math.max(0.4, (rawMax - rawMin) * 0.16);
  const maxVal = isBar ? Math.max(10, rawMax * 1.15) : rawMax + Math.max(0.4, (rawMax - rawMin) * 0.16);
  const span = Math.max(0.5, maxVal - minVal);

  const xAt = (i: number) => pad.l + (pts.length <= 1 ? iw / 2 : (i / (pts.length - 1)) * iw);
  const yAt = (v: number) => pad.t + ih - ((v - minVal) / span) * ih;
  const xPositions = pts.map((_, i) => xAt(i));

  // Grid & Y labels on full chart
  if (!opts.compact) {
    ctx.strokeStyle = gridColor;
    ctx.fillStyle = textColor;
    ctx.font = '11px -apple-system, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const steps = 3;
    for (let s = 0; s <= steps; s++) {
      const y = pad.t + (ih / steps) * s;
      const val = maxVal - (span / steps) * s;
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(cssWidth - pad.r, y);
      ctx.stroke();
      const label = val >= 100 ? String(Math.round(val)) : val.toFixed(1);
      ctx.fillText(label, pad.l - 6, y);
    }

    // X-axis first, mid, last labels
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const idxs = pts.length >= 3 ? [0, Math.floor((pts.length - 1) / 2), pts.length - 1] : [0, pts.length - 1];
    const seen = new Set<number>();
    for (const idx of idxs) {
      if (seen.has(idx) || !pts[idx]) continue;
      seen.add(idx);
      const lbl = pts[idx].localDate.slice(5);
      ctx.textAlign = idx === 0 ? 'left' : idx === pts.length - 1 ? 'right' : 'center';
      ctx.fillText(lbl, xAt(idx), cssHeight - 16);
    }
  }

  if (isBar) {
    const bw = Math.max(3, Math.min(18, (iw / Math.max(1, pts.length)) * 0.62));
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p.value === null || p.value === undefined) continue;
      const x = xAt(i) - bw / 2;
      const y = yAt(p.value);
      const h = Math.max(2, pad.t + ih - y);
      ctx.fillStyle = opts.highlightIndex === i ? opts.maColor || '#E9A44C' : opts.color;
      ctx.globalAlpha = opts.highlightIndex === i ? 1 : 0.85;
      ctx.beginPath();
      const rr = Math.min(4, bw / 2, h / 2);
      ctx.roundRect(x, y, bw, h, [rr, rr, 1, 1]);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else {
    // Line chart breaking cleanly across missing points (never zero-filling!)
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < pts.length; i++) {
      const v = pts[i].value;
      if (v === null || v === undefined) {
        started = false;
        continue;
      }
      if (!started) {
        ctx.moveTo(xAt(i), yAt(v));
        started = true;
      } else {
        ctx.lineTo(xAt(i), yAt(v));
      }
    }
    ctx.strokeStyle = opts.color;
    ctx.lineWidth = opts.compact ? 2 : 2.4;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();

    // Soft dots when point count <= 35
    if (pts.length <= 35) {
      for (let i = 0; i < pts.length; i++) {
        const v = pts[i].value;
        if (v === null || v === undefined) continue;
        const active = opts.highlightIndex === i;
        ctx.beginPath();
        ctx.arc(xAt(i), yAt(v), active ? 5 : opts.compact ? 2.4 : 3, 0, Math.PI * 2);
        ctx.fillStyle = active ? (opts.maColor || '#E9A44C') : opts.color;
        ctx.fill();
      }
    }

    // 7-day moving average dashed overlay
    if (opts.showMa7) {
      ctx.beginPath();
      let ms = false;
      for (let i = 0; i < pts.length; i++) {
        const mv = pts[i].ma7;
        if (mv === null || mv === undefined) {
          ms = false;
          continue;
        }
        if (!ms) {
          ctx.moveTo(xAt(i), yAt(mv));
          ms = true;
        } else {
          ctx.lineTo(xAt(i), yAt(mv));
        }
      }
      ctx.strokeStyle = opts.maColor || (opts.isDark ? '#7A9EEB' : '#6388D9');
      ctx.lineWidth = opts.compact ? 1.4 : 1.8;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // Highlight vertical guide
  if (!opts.compact && opts.highlightIndex !== null && opts.highlightIndex !== undefined && pts[opts.highlightIndex]) {
    const hi = opts.highlightIndex;
    const x = xAt(hi);
    ctx.beginPath();
    ctx.moveTo(x, pad.t);
    ctx.lineTo(x, pad.t + ih);
    ctx.strokeStyle = opts.isDark ? 'rgba(238,243,240,0.28)' : 'rgba(24,37,33,0.2)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  return { xPositions, padLeft: pad.l, innerWidth: iw };
}
