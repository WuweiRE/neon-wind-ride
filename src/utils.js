import * as THREE from 'three';

export const TAU = Math.PI * 2;
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => (v - a) / (b - a);
export const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const mod = (n, m) => ((n % m) + m) % m;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rngRange(rng, min, max) {
  return min + (max - min) * rng();
}

export function pick(rng, list) {
  return list[Math.floor(rng() * list.length) % list.length];
}

export function formatTime(seconds) {
  const safe = Math.max(0, seconds);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.floor((safe - Math.floor(safe)) * 100);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function formatClock(seconds) {
  const safe = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
}

export function createCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function canvasTexture(width, height, draw, { srgb = true, repeat = null, filter = THREE.LinearFilter } = {}) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  draw(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.minFilter = filter;
  texture.magFilter = filter;
  texture.generateMipmaps = filter !== THREE.NearestFilter;
  if (repeat) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeat[0], repeat[1]);
  }
  texture.needsUpdate = true;
  return texture;
}

export function glowTexture(size = 128) {
  return canvasTexture(size, size, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.16, 'rgba(255,255,255,.95)');
    g.addColorStop(0.38, 'rgba(255,255,255,.38)');
    g.addColorStop(0.72, 'rgba(255,255,255,.07)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

export function makeLabelTexture(text, {
  width = 512,
  height = 512,
  color = '#8ffcff',
  glow = '#18d7ff',
  background = 'rgba(4,8,20,.78)',
  border = 'rgba(74,241,255,.82)',
  font = '700 92px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
  vertical = false,
  padding = 34,
  align = 'center'
} = {}) {
  return canvasTexture(width, height, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    if (background !== 'transparent') {
      ctx.fillStyle = background;
      roundRect(ctx, padding, padding, w - padding * 2, h - padding * 2, 14);
      ctx.fill();
    }
    if (border) {
      ctx.strokeStyle = border;
      ctx.lineWidth = 5;
      ctx.shadowColor = glow;
      ctx.shadowBlur = 24;
      roundRect(ctx, padding, padding, w - padding * 2, h - padding * 2, 14);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.shadowColor = glow;
    ctx.shadowBlur = 26;
    if (vertical) {
      const chars = [...text];
      const step = Math.min((h - padding * 2 - 40) / Math.max(chars.length, 1), w * 0.54);
      const startY = h / 2 - (chars.length - 1) * step / 2;
      chars.forEach((ch, i) => ctx.fillText(ch, w / 2, startY + i * step));
    } else {
      const maxWidth = w - padding * 2 - 22;
      let fontSize = 92;
      ctx.font = font;
      while (ctx.measureText(text).width > maxWidth && fontSize > 26) {
        fontSize -= 2;
        ctx.font = font.replace(/\d+px/, `${fontSize}px`);
      }
      ctx.fillText(text, w / 2, h / 2);
    }
    ctx.shadowBlur = 0;
  });
}

export function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function seededNoise(x, y, seed = 0) {
  const v = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return v - Math.floor(v);
}

export function setShadowNone(object) {
  object.traverse((child) => {
    if (child.isMesh) child.castShadow = false;
    if (child.isMesh) child.receiveShadow = false;
  });
  return object;
}

export function disposeObject(root) {
  root.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      materials.forEach((m) => {
        if (m.map) m.map.dispose();
        m.dispose();
      });
    }
  });
}
