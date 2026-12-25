import type { TrendDataPoint } from '../../shared/schema/types';

Component({
  options: {
    styleIsolation: 'apply-shared',
  },
  properties: {
    points: { type: Array, value: [] },
    color: { type: String, value: '#287D65' },
    height: { type: Number, value: 180 },
    showMa7: { type: Boolean, value: true },
  },
  observers: {
    points() {
      this.draw();
    },
  },
  lifetimes: {
    ready() {
      this.draw();
    },
  },
  methods: {
    draw() {
      const pts = (this.data.points as TrendDataPoint[]) || [];
      const query = this.createSelectorQuery();
      query
        .select('#chartCanvas')
        .fields({ node: true, size: true })
        .exec((res) => {
          const item = res?.[0];
          if (!item || !item.node) return;
          const canvas = item.node as WechatMiniprogram.Canvas;
          const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
          const dpr = wx.getWindowInfo().pixelRatio || 2;
          const w = item.width || 300;
          const h = this.data.height;
          canvas.width = w * dpr;
          canvas.height = h * dpr;
          ctx.scale(dpr, dpr);
          ctx.clearRect(0, 0, w, h);

          const valid = pts.map((p) => p.value).filter((v): v is number => v !== null && v !== undefined);
          if (valid.length === 0) {
            ctx.fillStyle = '#74827B';
            ctx.font = '12px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('暂无有效采样数据（未记录不视作 0）', w / 2, h / 2);
            return;
          }

          const minV = Math.min(...valid);
          const maxV = Math.max(...valid);
          const span = Math.max(0.5, maxV - minV);
          const pad = { t: 16, r: 12, b: 22, l: 12 };
          const iw = w - pad.l - pad.r;
          const ih = h - pad.t - pad.b;

          const xAt = (i: number) => pad.l + (pts.length <= 1 ? iw / 2 : (i / (pts.length - 1)) * iw);
          const yAt = (v: number) => pad.t + ih - ((v - (minV - span * 0.12)) / (span * 1.24)) * ih;

          // Draw primary line breaking strictly across missing points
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
          ctx.strokeStyle = this.data.color;
          ctx.lineWidth = 2.2;
          ctx.lineJoin = 'round';
          ctx.stroke();

          if (this.data.showMa7) {
            ctx.beginPath();
            let mStart = false;
            for (let i = 0; i < pts.length; i++) {
              const mv = pts[i].ma7;
              if (mv === null || mv === undefined) {
                mStart = false;
                continue;
              }
              if (!mStart) {
                ctx.moveTo(xAt(i), yAt(mv));
                mStart = true;
              } else {
                ctx.lineTo(xAt(i), yAt(mv));
              }
            }
            ctx.strokeStyle = '#6388D9';
            ctx.lineWidth = 1.6;
            ctx.setLineDash([4, 3]);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        });
    },
  },
});
