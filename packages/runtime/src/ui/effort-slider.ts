import { formatPluginText } from '../locales/plugin-ui.ts';
import type { RuntimeConfig } from '../types.ts';

export interface EffortSliderState {
  labels: string[];
  index: number;
  disabled: boolean;
}

export interface EffortTheme {
  /** Computed style of a native model row (font family / colour). */
  row?: CSSStyleDeclaration | null;
  /** Computed style of the native section title ("模型"). */
  header?: CSSStyleDeclaration | null;
}

const SNAP_MS = 240;
const TRACK_H = 28;
const PAD = 3;
const THUMB = TRACK_H - PAD * 2; // 22px, fits cleanly inside the 28px capsule
const SPRITE_PX = 32;
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const reducedQuery = () => matchMedia('(prefers-reduced-motion: reduce)');
const reduced = () => reducedQuery().matches;
const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** Pixel position of the thumb centre for a 0..1 fraction. */
const thumbCss = (frac: number) => `calc(${frac * 100}% + ${TRACK_H / 2 - TRACK_H * frac}px)`;
/** Pixel width of the filled capsule wrapping the thumb for a 0..1 fraction. */
const fillCss = (frac: number) => `calc(${frac * 100}% + ${TRACK_H - TRACK_H * frac}px)`;

function tierFor(index: number, count: number): number {
  if (count <= 1) return 1;
  if (index <= 0) return 0;
  const max = count - 1;
  if (index >= max) return count >= 4 ? 3 : 2;
  return index / max >= 0.6 ? 2 : 1;
}

export const sliderCss = `
.ha-effort {
  flex-shrink:0; --ha-effort-color:var(--ha-accent,#4381da);
  display:flex; align-items:center; gap:8px;
  margin:4px 8px 4px; padding:4px 2px 2px;
  font-size:12px; line-height:18px; user-select:none;
}
.ha-effort-track {
  position:relative; flex:1; min-width:0; height:${TRACK_H}px; border-radius:${TRACK_H / 2}px; overflow:hidden;
  background:color-mix(in srgb,currentColor 8%,transparent);
  box-shadow:inset 0 0 0 1px color-mix(in srgb,currentColor 11%,transparent),inset 0 1px 2px rgba(0,0,0,.14);
}
.ha-effort-fill {
  position:absolute; left:0; top:0; bottom:0; width:var(--fill,${TRACK_H}px); border-radius:${TRACK_H / 2}px; pointer-events:none;
  background:linear-gradient(90deg,color-mix(in srgb,var(--ha-effort-color) 76%,#000 10%),var(--ha-effort-color));
  box-shadow:inset 0 1px 0 rgba(255,255,255,.22);
}
.ha-effort-sparks { position:absolute; inset:0; width:100%; height:100%; pointer-events:none }
.ha-effort-dots { position:absolute; inset:0; pointer-events:none }
.ha-effort-dots i {
  position:absolute; top:50%; width:4px; height:4px; transform:translate(-50%,-50%); border-radius:50%;
  background:currentColor; opacity:.30; transition:opacity .15s ease;
}
.ha-effort-dots i[data-on] { background:#fff; opacity:.45 }
.ha-effort input {
  position:absolute; top:0; bottom:0; left:${PAD}px; width:calc(100% - ${PAD * 2}px); height:100%;
  margin:0; padding:0; appearance:none; -webkit-appearance:none; background:transparent;
  cursor:pointer; outline:none; z-index:2;
}
.ha-effort input::-webkit-slider-runnable-track { height:${TRACK_H}px; background:transparent }
.ha-effort input::-webkit-slider-thumb {
  appearance:none; -webkit-appearance:none; width:${THUMB}px; height:${THUMB}px; margin-top:${PAD}px; border-radius:50%;
  background:radial-gradient(circle at 35% 30%,#fff,#f0f3f7);
  box-shadow:0 1px 4px rgba(0,0,0,.28),0 0 0 1px rgba(0,0,0,.06);
  transition:transform .16s ease,box-shadow .16s ease;
}
.ha-effort input:hover::-webkit-slider-thumb { transform:scale(1.06) }
.ha-effort input:active::-webkit-slider-thumb {
  transform:scale(1.1);
  box-shadow:0 2px 6px rgba(0,0,0,.32),0 0 0 1px rgba(0,0,0,.06),0 0 0 4px rgba(255,255,255,.22);
}
.ha-effort input:focus-visible::-webkit-slider-thumb {
  box-shadow:0 1px 4px rgba(0,0,0,.28),0 0 0 2px #fff,0 0 0 4px var(--ha-effort-color);
}
.ha-effort[data-snap] input::-webkit-slider-thumb { animation:ha-effort-pop .32s cubic-bezier(.2,.8,.2,1) }
@keyframes ha-effort-pop {
  0% { transform:scale(1.16); box-shadow:0 2px 6px rgba(0,0,0,.3),0 0 0 5px rgba(255,255,255,.28) }
  100% { transform:scale(1); box-shadow:0 1px 4px rgba(0,0,0,.28),0 0 0 1px rgba(0,0,0,.06) }
}
.ha-effort output {
  flex:none; min-width:38px; height:${TRACK_H}px; padding:0 7px; box-sizing:border-box;
  display:inline-flex; align-items:center; justify-content:center;
  border-radius:${TRACK_H / 2}px; white-space:nowrap; cursor:pointer;
  font-size:12px; line-height:16px; font-weight:600;
  color:var(--ha-effort-color);
  border:1px solid color-mix(in srgb,var(--ha-effort-color) 24%,transparent);
  background:linear-gradient(180deg,color-mix(in srgb,var(--ha-effort-color) 16%,transparent),color-mix(in srgb,var(--ha-effort-color) 10%,transparent));
  box-shadow:inset 0 1px 0 rgba(255,255,255,.32),0 1px 2px rgba(0,0,0,.06);
  transition:background .18s ease,border-color .18s ease,box-shadow .18s ease,transform .14s ease;
}
.ha-effort output:hover {
  border-color:color-mix(in srgb,var(--ha-effort-color) 42%,transparent);
  background:linear-gradient(180deg,color-mix(in srgb,var(--ha-effort-color) 22%,transparent),color-mix(in srgb,var(--ha-effort-color) 14%,transparent));
}
.ha-effort output:active { transform:scale(.96) }
.ha-effort output[data-tier="0"] {
  border-color:color-mix(in srgb,var(--ha-effort-color) 18%,transparent);
  background:linear-gradient(180deg,color-mix(in srgb,var(--ha-effort-color) 11%,transparent),color-mix(in srgb,var(--ha-effort-color) 7%,transparent));
}
.ha-effort output[data-tier="2"] {
  border-color:color-mix(in srgb,var(--ha-effort-color) 36%,transparent);
  background:linear-gradient(180deg,color-mix(in srgb,var(--ha-effort-color) 22%,transparent),color-mix(in srgb,var(--ha-effort-color) 14%,transparent));
  box-shadow:inset 0 1px 0 rgba(255,255,255,.36),0 0 10px color-mix(in srgb,var(--ha-effort-color) 18%,transparent);
}
.ha-effort output[data-tier="3"] {
  border-color:color-mix(in srgb,var(--ha-effort-color) 48%,transparent);
  background:linear-gradient(180deg,color-mix(in srgb,var(--ha-effort-color) 29%,transparent),color-mix(in srgb,var(--ha-effort-color) 18%,transparent));
  box-shadow:inset 0 1px 0 rgba(255,255,255,.42),0 0 12px color-mix(in srgb,var(--ha-effort-color) 26%,transparent);
  animation:ha-tier-glow 2.4s ease-in-out infinite;
}
@keyframes ha-tier-glow {
  0%,100% { box-shadow:inset 0 1px 0 rgba(255,255,255,.42),0 0 10px color-mix(in srgb,var(--ha-effort-color) 20%,transparent) }
  50% { box-shadow:inset 0 1px 0 rgba(255,255,255,.48),0 0 15px color-mix(in srgb,var(--ha-effort-color) 34%,transparent) }
}
.ha-effort[data-snap] output { animation:ha-badge-pop .26s cubic-bezier(.2,.8,.2,1) }
@keyframes ha-badge-pop {
  0% { transform:scale(1.08) }
  100% { transform:scale(1) }
}
@media (prefers-reduced-motion:reduce) {
  .ha-effort output[data-tier="3"], .ha-effort[data-snap] output { animation:none }
}
.ha-effort-hint {
  display:none; position:absolute; inset:0; align-items:center; justify-content:center;
  font-size:11px; opacity:.58; pointer-events:none; white-space:nowrap; z-index:1;
}
.ha-effort[data-disabled] .ha-effort-track { opacity:.65 }
.ha-effort[data-disabled] .ha-effort-fill,
.ha-effort[data-disabled] .ha-effort-dots,
.ha-effort[data-disabled] output { display:none }
.ha-effort[data-disabled] .ha-effort-hint { display:flex }
.ha-effort[aria-busy="true"] .ha-effort-hint { opacity:0 }
.ha-effort[data-disabled] input { cursor:default }
.ha-effort[data-disabled] input::-webkit-slider-thumb { opacity:0 }
`;

interface AmbientMote {
  x: number; y: number; vx: number;
  age: number; life: number; size: number;
  star: boolean; tone: number; rot: number; spin: number;
  phase: number; freq: number; amp: number;
}

interface BurstSpark {
  x: number; y: number; vx: number; vy: number;
  age: number; life: number; size: number;
  star: boolean; tone: number; rot: number; spin: number;
}

interface Sweep {
  x: number; speed: number; width: number; alpha: number;
}

function clipPill(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.beginPath();
  ctx.roundRect(0, 0, w, h, h / 2);
  ctx.clip();
}

function makeSprite(rgb: [number, number, number], toneIdx: number, star: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = SPRITE_PX;
  c.height = SPRITE_PX;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  const half = SPRITE_PX / 2;
  const [cr, cg, cb] = rgb;
  const glow = ctx.createRadialGradient(half, half, 0, half, half, half);
  glow.addColorStop(0, `rgba(${Math.min(255, cr + 75)},${Math.min(255, cg + 75)},${Math.min(255, cb + 75)},0.55)`);
  glow.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, SPRITE_PX, SPRITE_PX);

  const mix = toneIdx === 0 ? 0.32 : toneIdx === 1 ? 0.62 : 0.90;
  const r = Math.round(cr + (255 - cr) * mix);
  const g = Math.round(cg + (255 - cg) * mix);
  const b = Math.round(cb + (255 - cb) * mix);
  ctx.fillStyle = `rgb(${r},${g},${b})`;

  ctx.beginPath();
  if (star) {
    const outer = half * 0.62;
    const inner = outer * 0.34;
    for (let k = 0; k < 8; k++) {
      const ang = (k * Math.PI) / 4;
      const rad = k % 2 ? inner : outer;
      ctx.lineTo(half + Math.cos(ang) * rad, half + Math.sin(ang) * rad);
    }
    ctx.closePath();
  } else {
    ctx.arc(half, half, half * 0.24, 0, Math.PI * 2);
  }
  ctx.fill();
  return c;
}

/**
 * Contained Canvas particle field inside the capsule slider.
 * Uses cached dimensions, cached theme color, and pre-rendered offscreen sprites
 * so frame() performs zero DOM reads and zero gradient allocations.
 */
class Sparks {
  readonly canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d');
  private ambient: AmbientMote[] = [];
  private bursts: BurstSpark[] = [];
  private sweeps: Sweep[] = [];
  private raf = 0;
  private last = 0;
  private sheenCooldown = 1.2;
  private dpr = 1;
  private w = 0;
  private h = 0;
  private frac = 0;
  private active = false;
  private rgb: [number, number, number] = [67, 129, 218];
  private colorKey = '';
  private orbSprites: HTMLCanvasElement[] = [];
  private starSprites: HTMLCanvasElement[] = [];
  private ro?: ResizeObserver;
  private mq = reducedQuery();
  private onMotion = () => {
    if (this.mq.matches) this.clear();
    else if (this.active) this.ensure();
  };

  constructor(host: HTMLElement) {
    this.canvas.className = 'ha-effort-sparks';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.dataset.live = '0';
    this.canvas.dataset.burst = '0';
    host.append(this.canvas);
    this.mq.addEventListener('change', this.onMotion);
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(entries => {
        const box = entries[0]?.contentRect;
        if (box && box.width > 0 && box.height > 0) {
          this.applySize(box.width, box.height);
          if (this.active && !reduced()) this.ensure();
        } else {
          this.w = 0;
          this.h = 0;
          if (this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; }
        }
      });
      this.ro.observe(this.canvas);
    }
  }

  private applySize(w: number, h: number) {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = w;
    this.h = h;
    const W = Math.round(w * this.dpr);
    const H = Math.round(h * this.dpr);
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
    }
  }

  private syncSize(): boolean {
    if (this.w > 0 && this.h > 0) return true;
    const r = this.canvas.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    this.applySize(r.width, r.height);
    return true;
  }

  syncColor() {
    if (!this.ctx) return;
    const raw = getComputedStyle(this.canvas).getPropertyValue('--ha-effort-color').trim();
    if (raw && raw !== this.colorKey) {
      this.colorKey = raw;
      this.ctx.fillStyle = '#000';
      this.ctx.fillStyle = raw;
      const s = String(this.ctx.fillStyle);
      const hex = /^#([0-9a-f]{6})$/i.exec(s);
      if (hex) {
        const n = parseInt(hex[1]!, 16);
        this.rgb = [n >> 16, (n >> 8) & 255, n & 255];
      } else {
        const m = s.match(/[\d.]+/g);
        if (m && m.length >= 3) this.rgb = [Number(m[0]), Number(m[1]), Number(m[2])];
      }
      this.rebuildSprites();
    } else if (!this.orbSprites.length) {
      this.rebuildSprites();
    }
  }

  private rebuildSprites() {
    this.orbSprites = [0, 1, 2].map(i => makeSprite(this.rgb, i, false));
    this.starSprites = [0, 1, 2].map(i => makeSprite(this.rgb, i, true));
  }

  private thumbX(frac: number) { return TRACK_H / 2 + Math.max(0, this.w - TRACK_H) * frac; }
  private fillW(frac: number) { return Math.min(this.w, TRACK_H + Math.max(0, this.w - TRACK_H) * frac); }

  setState(frac: number, active: boolean) {
    this.frac = Math.min(1, Math.max(0, frac));
    this.active = active;
    if (!active || reduced()) {
      this.clear();
      return;
    }
    this.ensure();
  }

  /** Soft glowing motes trailing behind the thumb while dragging. */
  trail(frac: number, delta: number) {
    if (!delta || !this.active || reduced() || !this.syncSize()) return;
    if (!this.orbSprites.length) this.syncColor();
    const count = Math.min(4, Math.max(1, Math.round(Math.abs(delta) * Math.max(1, this.w - TRACK_H) / 6)));
    const dir = Math.sign(delta);
    const x = this.thumbX(frac);
    for (let i = 0; i < count; i++) {
      this.addBurst({
        x: x + rand(-3, 3), y: this.h / 2 + rand(-5, 5),
        vx: -dir * rand(28, 92) + rand(-12, 12), vy: rand(-34, 34),
        life: rand(0.32, 0.56), size: rand(1.0, 2.1),
        star: Math.random() < 0.18 + frac * 0.22, tone: Math.floor(rand(0, 3)),
      });
    }
    this.ensure();
  }

  /** Contained radial burst + internal sweep wave when snapping onto a stop. */
  burst(frac: number) {
    if (!this.active || reduced() || !this.syncSize()) return;
    if (!this.orbSprites.length) this.syncColor();
    const x = this.thumbX(frac);
    const n = 16;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rand(-0.22, 0.22);
      const speed = rand(40, 145);
      this.addBurst({
        x, y: this.h / 2,
        vx: Math.cos(a) * speed, vy: Math.sin(a) * speed * 0.65,
        life: rand(0.42, 0.72), size: rand(1.1, 2.3),
        star: i % 3 === 0, tone: i % 3,
      });
    }
    this.sweeps.push({ x: -24, speed: 240 + frac * 120, width: 44, alpha: 0.34 });
    this.ensure();
  }

  private spawnAmbient(fillW: number, randomAge: boolean): AmbientMote {
    const f = this.frac;
    const life = rand(1.3, 2.4 - f * 0.45);
    return {
      x: rand(4, Math.max(8, fillW - 4)),
      y: rand(4, Math.max(8, this.h - 4)),
      vx: (14 + f * 34) * rand(0.65, 1.35),
      age: randomAge ? rand(0, life * 0.85) : 0,
      life,
      size: rand(0.85, 1.65 + f * 0.65),
      star: Math.random() < 0.12 + f * 0.30,
      tone: Math.floor(rand(0, 3)),
      rot: rand(0, Math.PI),
      spin: rand(-1.8, 1.8),
      phase: rand(0, Math.PI * 2),
      freq: rand(2.2, 4.2),
      amp: rand(0.6, 2.0),
    };
  }

  private addBurst(p: Pick<BurstSpark, 'x' | 'y' | 'vx' | 'vy' | 'life' | 'size' | 'star' | 'tone'>) {
    if (this.bursts.length > 100) this.bursts.shift();
    this.bursts.push({ ...p, age: 0, rot: rand(0, Math.PI), spin: rand(-3.5, 3.5) });
    this.syncCounts();
  }

  private syncCounts() {
    this.canvas.dataset.live = String(this.ambient.length + this.bursts.length + this.sweeps.length);
    this.canvas.dataset.burst = String(this.bursts.length);
  }

  private ensure() {
    this.syncCounts();
    if (this.raf || !this.active || reduced()) return;
    // Defer first frame to rAF so menu mount stays completely unblocked.
    this.last = 0;
    this.raf = requestAnimationFrame(t => this.frame(t));
  }

  private drawParticle(
    ctx: CanvasRenderingContext2D,
    x: number, y: number, s: number, a: number,
    star: boolean, rot: number, tone: number,
  ) {
    const sprite = (star ? this.starSprites : this.orbSprites)[tone];
    if (!sprite) return;
    const drawR = s * 3.1;
    ctx.globalAlpha = a;
    if (star) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.drawImage(sprite, -drawR, -drawR, drawR * 2, drawR * 2);
      ctx.restore();
    } else {
      ctx.drawImage(sprite, x - drawR, y - drawR, drawR * 2, drawR * 2);
    }
  }

  private frame(now: number) {
    const ctx = this.ctx;
    if (!ctx || !this.active || reduced() || !this.canvas.isConnected) {
      this.clear();
      return;
    }
    if (!this.w || !this.h) {
      if (!this.syncSize()) {
        this.raf = 0;
        return;
      }
    }
    if (!this.orbSprites.length) this.syncColor();

    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0.016;
    this.last = now;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, this.w, this.h);

    const f = this.frac;
    const fillW = this.fillW(f);
    const targetAmbient = Math.round(7 + f * 23);

    while (this.ambient.length < targetAmbient) {
      this.ambient.push(this.spawnAmbient(fillW, true));
    }
    if (this.ambient.length > targetAmbient) {
      this.ambient.length = targetAmbient;
    }

    // Periodic gentle sheen at higher effort levels.
    if (f >= 0.45) {
      this.sheenCooldown -= dt;
      if (this.sheenCooldown <= 0) {
        this.sweeps.push({ x: -24, speed: 70 + f * 60, width: 38, alpha: 0.12 + f * 0.10 });
        this.sheenCooldown = rand(1.9 - f * 0.7, 2.8 - f * 0.8);
      }
    }

    // 1) Filled-bar layer: ambient flowing motes + internal sheen sweeps.
    ctx.save();
    clipPill(ctx, fillW, this.h);

    this.sweeps = this.sweeps.filter(sw => {
      sw.x += sw.speed * dt;
      return sw.x - sw.width < fillW + 8;
    });
    for (const sw of this.sweeps) {
      const grad = ctx.createLinearGradient(sw.x - sw.width / 2, 0, sw.x + sw.width / 2, 0);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.5, `rgba(255,255,255,${sw.alpha.toFixed(3)})`);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(sw.x - sw.width / 2, 0, sw.width, this.h);
    }

    for (let i = 0; i < this.ambient.length; i++) {
      const m = this.ambient[i]!;
      m.age += dt;
      m.x += m.vx * dt;
      m.rot += m.spin * dt;
      if (m.age >= m.life || m.x > fillW - 2) {
        this.ambient[i] = this.spawnAmbient(fillW, false);
        this.ambient[i]!.x = rand(4, Math.max(8, fillW * 0.55));
        continue;
      }
      const t = m.age / m.life;
      const a = Math.sin(Math.PI * t) * (0.45 + f * 0.48);
      const y = Math.min(this.h - 4, Math.max(4, m.y + Math.sin(m.age * m.freq + m.phase) * m.amp));
      this.drawParticle(ctx, m.x, y, m.size, a, m.star, m.rot, m.tone);
    }
    ctx.restore();

    // 2) Full-capsule layer: drag trail & snap burst sparks.
    if (this.bursts.length) {
      ctx.save();
      clipPill(ctx, this.w, this.h);
      const drag = Math.pow(0.91, dt * 60);
      this.bursts = this.bursts.filter(p => (p.age += dt) < p.life);
      for (const p of this.bursts) {
        p.vx *= drag;
        p.vy *= drag;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.y < 4) { p.y = 4; p.vy = Math.abs(p.vy) * 0.5; }
        else if (p.y > this.h - 4) { p.y = this.h - 4; p.vy = -Math.abs(p.vy) * 0.5; }
        p.rot += p.spin * dt;
        const t = p.age / p.life;
        const a = Math.min(1, t / 0.12) * Math.pow(1 - t, 1.35);
        const s = p.size * (1 - t * 0.4);
        this.drawParticle(ctx, p.x, p.y, s, a, p.star, p.rot, p.tone);
      }
      ctx.restore();
    }

    ctx.globalAlpha = 1;
    this.syncCounts();
    this.raf = requestAnimationFrame(t => this.frame(t));
  }

  clear() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.ambient = [];
    this.bursts = [];
    this.sweeps = [];
    this.syncCounts();
    if (this.ctx && this.canvas.width && this.canvas.height) {
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  destroy() {
    this.active = false;
    this.ro?.disconnect();
    this.mq.removeEventListener('change', this.onMotion);
    this.clear();
    this.canvas.remove();
  }
}

/**
 * Single-row, continuous, auto-snapping thick capsule effort slider with Sparkle Tier badge.
 * One instance is reused for the whole menu lifetime so switching models never rebuilds it.
 */
export class EffortSlider {
  readonly el = document.createElement('section');
  private track: HTMLElement;
  private fill: HTMLElement;
  private dotsHost: HTMLElement;
  private hint: HTMLElement;
  private input: HTMLInputElement;
  private out: HTMLOutputElement;
  private sparks: Sparks;
  private dots: HTMLElement[] = [];
  private labels: string[] = [];
  private key = '\u0000';
  private lastTier = -1;
  private disabled = true;
  private value = 0;
  private dragging = false;
  private tween = 0;
  private tweenTarget = 0;
  private snapTimer: ReturnType<typeof setTimeout> | null = null;
  private onCommit: (index: number) => void = () => {};

  constructor() {
    const el = this.el;
    el.className = 'ha-effort';
    el.dataset.haIgnore = 'true';
    el.innerHTML =
      '<div class="ha-effort-track">' +
      '<div class="ha-effort-fill" aria-hidden="true"></div>' +
      '<div class="ha-effort-dots" aria-hidden="true"></div>' +
      '<input type="range" min="0" step="any">' +
      '<span class="ha-effort-hint" aria-hidden="true"></span>' +
      '</div><output></output>';
    this.track = el.querySelector('.ha-effort-track')!;
    this.fill = el.querySelector('.ha-effort-fill')!;
    this.dotsHost = el.querySelector('.ha-effort-dots')!;
    this.input = el.querySelector('input')!;
    this.hint = el.querySelector('.ha-effort-hint')!;
    this.out = el.querySelector('output')!;
    // Insert canvas right after .ha-effort-fill so it paints above fill and below dots/thumb.
    this.sparks = new Sparks(this.track);
    this.fill.after(this.sparks.canvas);

    this.out.addEventListener('click', () => {
      if (this.disabled || this.labels.length < 2) return;
      const next = (Math.round(this.value) + 1) % this.labels.length;
      this.commit(next);
    });

    const input = this.input;
    input.addEventListener('pointerdown', () => { this.dragging = true; this.cancelTween(); });
    for (const type of ['pointerup', 'pointercancel']) input.addEventListener(type, () => { this.dragging = false; });
    input.addEventListener('input', () => {
      const prev = this.value;
      this.value = input.valueAsNumber;
      this.paint(this.value);
      const max = this.max();
      this.sparks.trail(this.value / max, (this.value - prev) / max);
    });
    input.addEventListener('change', () => {
      this.dragging = false;
      this.commit(Math.round(input.valueAsNumber));
    });
    input.addEventListener('keydown', e => {
      const last = this.labels.length - 1;
      const cur = Math.round(this.value);
      const next = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? cur - 1
        : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? cur + 1
        : e.key === 'Home' ? 0 : e.key === 'End' ? last : null;
      if (next === null) return;
      e.preventDefault();
      this.commit(next);
    });
    el.addEventListener('keydown', e => { if (e.key !== 'Escape') e.stopPropagation(); });
    for (const type of ['pointerdown', 'mousedown', 'click', 'pointermove']) el.addEventListener(type, e => e.stopPropagation());
  }

  private max() { return Math.max(1, this.labels.length - 1); }

  focus() { this.input.focus(); }

  destroy() {
    this.cancelTween();
    if (this.snapTimer) clearTimeout(this.snapTimer);
    this.sparks.destroy();
    this.el.remove();
  }

  theme({ row }: EffortTheme) {
    if (row) {
      const s = this.el.style;
      s.setProperty('font-family', row.fontFamily);
      s.setProperty('letter-spacing', row.letterSpacing);
      s.setProperty('color', row.color);
    }
    this.sparks.syncColor();
  }

  update(config: RuntimeConfig, state: EffortSliderState, onCommit: (index: number) => void) {
    this.onCommit = onCommit;
    this.cfg = config;
    this.input.setAttribute('aria-label', formatPluginText(config, 'effort.title'));
    const key = state.labels.join('\u0001');
    if (key !== this.key) this.rebuild(state.labels);
    this.disabled = state.disabled;
    this.el.toggleAttribute('data-disabled', state.disabled);
    this.input.disabled = state.disabled;
    if (state.disabled) {
      this.cancelTween();
      this.sparks.setState(0, false);
      this.setValue(0);
      return;
    }
    if (this.dragging) return;
    if (this.tween && this.tweenTarget === state.index) return;
    this.cancelTween();
    this.setValue(state.index);
  }

  private rebuild(labels: string[]) {
    this.labels = labels;
    this.key = labels.join('\u0001');
    const max = this.max();
    this.input.max = String(max);
    this.dotsHost.replaceChildren();
    this.dots = labels.map((_, i) => {
      const dot = document.createElement('i');
      dot.style.left = thumbCss(i / max);
      this.dotsHost.append(dot);
      return dot;
    });
  }

  private paint(v: number) {
    const max = this.max();
    const frac = Math.min(1, Math.max(0, v / max));
    this.fill.style.setProperty('--fill', fillCss(frac));
    this.sparks.setState(frac, !this.disabled);
    if (this.disabled) return;
    const nearest = this.tween
      ? this.tweenTarget
      : Math.min(this.labels.length - 1, Math.max(0, Math.round(v)));
    const label = this.labels[nearest] ?? '';
    if (this.out.textContent !== label) this.out.textContent = label;
    const tier = tierFor(nearest, this.labels.length);
    if (tier !== this.lastTier) {
      this.lastTier = tier;
      this.out.dataset.tier = String(tier);
    }
    this.input.setAttribute('aria-valuetext', label);
    this.dots.forEach((dot, j) => {
      dot.style.opacity = Math.abs(v - j) < 0.38 ? '0' : '';
      dot.toggleAttribute('data-on', j < v);
    });
  }

  private setValue(v: number) {
    this.value = v;
    this.input.value = String(v);
    this.paint(v);
    if (this.disabled) {
      const text = formatPluginText(this.configRef(), 'effort.unsupported');
      if (this.hint.textContent !== text) this.hint.textContent = text;
      if (this.out.textContent) this.out.textContent = '';
    }
  }

  private cfg?: RuntimeConfig;
  private configRef() { return this.cfg!; }

  private cancelTween() {
    if (this.tween) cancelAnimationFrame(this.tween);
    this.tween = 0;
  }

  private tweenTo(target: number) {
    this.cancelTween();
    this.tweenTarget = target;
    const from = this.value;
    if (Math.abs(from - target) < 1e-3 || reduced()) {
      this.setValue(target);
      return;
    }
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / SNAP_MS);
      if (t >= 1) {
        this.tween = 0;
        this.setValue(target);
        return;
      }
      this.setValue(from + (target - from) * easeOutCubic(t));
      this.tween = requestAnimationFrame(step);
    };
    this.tween = requestAnimationFrame(step);
    // Update the badge & tier icon immediately while the thumb eases into place.
    this.paint(from);
  }

  private commit(index: number) {
    if (this.disabled || !this.labels.length) return;
    index = Math.min(this.labels.length - 1, Math.max(0, index));
    this.tweenTo(index);
    this.sparks.burst(index / this.max());
    this.el.removeAttribute('data-snap');
    void this.el.offsetWidth;
    if (!reduced()) {
      this.el.setAttribute('data-snap', '');
      if (this.snapTimer) clearTimeout(this.snapTimer);
      this.snapTimer = setTimeout(() => this.el.removeAttribute('data-snap'), 360);
    }
    this.onCommit(index);
  }
}
