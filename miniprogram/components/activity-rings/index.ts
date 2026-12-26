Component({
  options: {
    styleIsolation: 'apply-shared',
  },
  properties: {
    activityRatio: { type: Number, value: -1 },
    exerciseRatio: { type: Number, value: -1 },
    waterRatio: { type: Number, value: -1 },
    size: { type: Number, value: 144 },
  },
  observers: {
    'activityRatio, exerciseRatio, waterRatio': function () {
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
      const query = this.createSelectorQuery();
      query
        .select('#ringsCanvas')
        .fields({ node: true, size: true })
        .exec((res) => {
          const item = res?.[0];
          if (!item || !item.node) return;
          const canvas = item.node as WechatMiniprogram.Canvas;
          const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
          const dpr = wx.getWindowInfo().pixelRatio || 2;
          const size = this.data.size;
          canvas.width = size * dpr;
          canvas.height = size * dpr;
          ctx.scale(dpr, dpr);
          ctx.clearRect(0, 0, size, size);

          const cx = size / 2;
          const cy = size / 2;
          const specs = [
            { ratio: this.data.activityRatio, r: size * 0.42, color: '#287D65', track: 'rgba(40,125,101,0.14)' },
            { ratio: this.data.exerciseRatio, r: size * 0.30, color: '#E9A44C', track: 'rgba(233,164,76,0.16)' },
            { ratio: this.data.waterRatio, r: size * 0.18, color: '#6388D9', track: 'rgba(99,136,217,0.16)' },
          ];
          const lw = size * 0.082;
          for (const s of specs) {
            ctx.beginPath();
            ctx.arc(cx, cy, s.r, 0, Math.PI * 2);
            ctx.strokeStyle = s.track;
            ctx.lineWidth = lw;
            ctx.stroke();

            if (s.ratio >= 0) {
              const clamped = Math.min(1, Math.max(0.02, s.ratio));
              ctx.beginPath();
              ctx.arc(cx, cy, s.r, -Math.PI / 2, -Math.PI / 2 + clamped * Math.PI * 2);
              ctx.strokeStyle = s.color;
              ctx.lineWidth = lw;
              ctx.lineCap = 'round';
              ctx.stroke();
            }
          }
        });
    },
  },
});
