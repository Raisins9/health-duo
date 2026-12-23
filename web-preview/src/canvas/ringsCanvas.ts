export function drawActivityRings(
  canvas: HTMLCanvasElement,
  params: {
    activityRatio: number | null;
    exerciseRatio: number | null;
    waterRatio: number | null;
    isDark: boolean;
  },
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const rect = canvas.parentElement?.getBoundingClientRect();
  const size = Math.round(Math.min(rect?.width || 132, rect?.height || 132));
  const dpr = window.devicePixelRatio || 2;
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, size, size);

  const cx = size / 2;
  const cy = size / 2;
  const lw = Math.max(9, size * 0.088);
  const gap = lw * 1.24;

  const specs = [
    {
      ratio: params.activityRatio,
      r: size * 0.43,
      color: params.isDark ? '#3BA386' : '#287D65',
      track: params.isDark ? 'rgba(59, 163, 134, 0.20)' : 'rgba(40, 125, 101, 0.13)',
    },
    {
      ratio: params.exerciseRatio,
      r: size * 0.43 - gap,
      color: params.isDark ? '#F0B462' : '#E9A44C',
      track: params.isDark ? 'rgba(240, 180, 98, 0.20)' : 'rgba(233, 164, 76, 0.15)',
    },
    {
      ratio: params.waterRatio,
      r: size * 0.43 - gap * 2,
      color: params.isDark ? '#7A9EEB' : '#6388D9',
      track: params.isDark ? 'rgba(122, 158, 235, 0.20)' : 'rgba(99, 136, 217, 0.14)',
    },
  ];

  for (const s of specs) {
    ctx.beginPath();
    ctx.arc(cx, cy, s.r, 0, Math.PI * 2);
    ctx.strokeStyle = s.track;
    ctx.lineWidth = lw;
    ctx.stroke();

    if (s.ratio !== null && s.ratio >= 0) {
      const clamped = Math.min(1, Math.max(0.03, s.ratio));
      ctx.beginPath();
      ctx.arc(cx, cy, s.r, -Math.PI / 2, -Math.PI / 2 + clamped * Math.PI * 2);
      ctx.strokeStyle = s.color;
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
  }
}
