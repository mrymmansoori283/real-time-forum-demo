
(() => {
  const host = document.getElementById('bg-lines');
  if (!host) return;

  const ORIGINAL_COLORS = ['#a9b9dc', '#e59ab1', '#c3b0dc', '#9fd0ad', '#f1b79f', '#eadc92', '#b99ad0'];
  const themeColors = () => (window.Theme && Theme.bubbleColors && Theme.bubbleColors()) || ORIGINAL_COLORS;
  let COLORS = themeColors();
  const TAU = Math.PI * 2;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const CELL = 140;                 
  const MIN_CELL = 95;              
  const MIN_R = 34, MAX_R = 95;     
  const WANDER = 0.85;              
  const MIN_F = 0.08, MAX_F = 0.28; 
  const PULSE = 0.2;                
  const MIN_PULSE_SPEED = 0.25, MAX_PULSE_SPEED = 0.8;  

  const canvas = document.createElement('canvas');
  host.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0;
  let bubbles = [];
  let t = 0;

  function makeBubble(hx, hy, cell) {
    const r = MIN_R + Math.pow(Math.random(), 1.6) * (MAX_R - MIN_R);
    return {
      hx, hy, x: hx, y: hy, r,
      color: pick(COLORS),
      ax: cell * WANDER * rand(0.5, 1), ay: cell * WANDER * rand(0.5, 1),   
      fx: rand(MIN_F, MAX_F), fy: rand(MIN_F, MAX_F),                        
      fx2: rand(MIN_F, MAX_F) * 2.3, fy2: rand(MIN_F, MAX_F) * 2.3,         
      px: rand(0, TAU), py: rand(0, TAU), px2: rand(0, TAU), py2: rand(0, TAU),
      pf: rand(MIN_PULSE_SPEED, MAX_PULSE_SPEED), pp: rand(0, TAU),          
      pa: rand(0.4, 1) * PULSE,                                              
    };
  }

  function build() {
    const cell = Math.max(MIN_CELL, Math.min(CELL, Math.min(W, H) / 2.5));
    bubbles = [];
    for (let gy = -cell; gy < H + cell; gy += cell) {
      for (let gx = -cell; gx < W + cell; gx += cell) {
        const hx = gx + cell / 2 + rand(-0.35, 0.35) * cell;   
        const hy = gy + cell / 2 + rand(-0.35, 0.35) * cell;
        bubbles.push(makeBubble(hx, hy, cell));
      }
    }
    bubbles.sort((a, b) => b.r - a.r);                          
    place();
  }

  const radiusOf = (b) => b.r * (1 + b.pa * Math.sin(t * b.pf + b.pp));

  function place() {
    for (const b of bubbles) {
      b.x = b.hx + b.ax * (0.7 * Math.sin(t * b.fx + b.px) + 0.3 * Math.sin(t * b.fx2 + b.px2));
      b.y = b.hy + b.ay * (0.7 * Math.sin(t * b.fy + b.py) + 0.3 * Math.sin(t * b.fy2 + b.py2));
    }
  }

  function drawBubble(b) {
    const r = radiusOf(b);
    if (b.x + r < 0 || b.x - r > W || b.y + r < 0 || b.y - r > H) return;   
    ctx.beginPath();
    ctx.arc(b.x, b.y, r, 0, TAU);
    ctx.fillStyle = b.color;          
    ctx.fill();
  }

  function render() {
    ctx.clearRect(0, 0, W, H);
    for (const b of bubbles) drawBubble(b);
  }

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    build();
    render();
  }

  resize();
  addEventListener('resize', resize);
  addEventListener('themechange', () => { COLORS = themeColors(); for (const b of bubbles) b.color = pick(COLORS); render(); });
  if (reduce) return;

  function step(dt) {
    t += dt;
    place();
    render();
  }

  let last = performance.now();
  (function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    step(dt);
    requestAnimationFrame(frame);
  })(last);
})();