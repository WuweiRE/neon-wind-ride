import * as THREE from 'three';

// 雨丝、速度感和拾取爆闪。全部由 GPU 动画/对象池驱动，不加载贴图文件。
export class Effects {
  constructor(scene, quality = 'high') {
    this.scene = scene;
    this.rain = buildRain(quality === 'low' ? 380 : 680);
    scene.add(this.rain.group);
    this.particles = new ParticlePool(scene, quality === 'low' ? 160 : 320);
    this.quality = quality;
  }

  update(dt, time, playerPosition, speed) {
    this.rain.group.position.set(playerPosition.x, 0, playerPosition.z);
    this.rain.material.uniforms.uTime.value = time;
    this.rain.group.visible = true;
    this.particles.update(dt);
  }

  burst(position, color = 0xffc24d, count = 24, power = 1) {
    this.particles.spawn(position, color, count, power);
  }

  reset() {
    this.particles.clear();
  }
}

function buildRain(count) {
  const vertexCount = count * 2;
  const positions = new Float32Array(vertexCount * 3);
  const speed = new Float32Array(vertexCount);
  const phase = new Float32Array(vertexCount);
  const tails = new Float32Array(vertexCount);
  for (let i = 0; i < count; i += 1) {
    const x = (Math.random() - 0.5) * 95;
    const z = (Math.random() - 0.5) * 95;
    const y = Math.random() * 38;
    const length = 0.45 + Math.random() * 0.8;
    const dropSpeed = 17 + Math.random() * 13;
    const dropPhase = Math.random() * 38;
    for (let v = 0; v < 2; v += 1) {
      const index = i * 2 + v;
      positions[index * 3] = x;
      positions[index * 3 + 1] = y;
      positions[index * 3 + 2] = z;
      speed[index] = dropSpeed;
      phase[index] = dropPhase;
      tails[index] = v === 0 ? 0 : length;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geo.setAttribute('aTail', new THREE.BufferAttribute(tails, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aSpeed;
      attribute float aPhase;
      attribute float aTail;
      uniform float uTime;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        p.y = mod(p.y - uTime * aSpeed + aPhase, 38.0) - 1.5 + aTail;
        p.x += 0.03 * clamp(aTail, 0.0, 1.0);
        p.z += 0.02 * clamp(aTail, 0.0, 1.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vAlpha = 0.08 + 0.3 * 1.0 - smoothstep(3.0, 35.0, -mv.z);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        gl_FragColor = vec4(0.35, 0.8, 0.95, vAlpha);
      }
    `
  });
  const group = new THREE.Group();
  group.name = 'Rain';
  const lines = new THREE.LineSegments(geo, material);
  lines.frustumCulled = false;
  group.add(lines);
  return { group, material, lines };
}

class ParticlePool {
  constructor(scene, count) {
    this.count = count;
    this.positions = new Float32Array(count * 3);
    this.colors = new Float32Array(count * 3);
    this.sizes = new Float32Array(count);
    this.alphas = new Float32Array(count);
    this.velocities = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    this.maxLife = new Float32Array(count);
    this.cursor = 0;
    for (let i = 0; i < count; i += 1) {
      this.positions[i * 3 + 1] = -100;
      this.alphas[i] = 0;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aAlpha;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = color;
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * 460.0 / max(1.0, -mv.z), 1.0, 42.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          if (d > 0.5) discard;
          float a = 1.0 - smoothstep(0.05, 0.5, d) * vAlpha;
          gl_FragColor = vec4(vColor * 1.4, a);
        }
      `
    });
    this.points = new THREE.Points(geo, material);
    this.points.name = 'PickupParticles';
    this.points.frustumCulled = false;
    this.geometry = geo;
    scene.add(this.points);
  }

  spawn(position, colorHex, count = 24, power = 1) {
    const color = new THREE.Color(colorHex);
    for (let i = 0; i < count; i += 1) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.count;
      const angle = Math.random() * Math.PI * 2;
      const upward = 0.5 + Math.random() * 1.5;
      const radial = (0.5 + Math.random()) * power * 3.4;
      this.positions[idx * 3] = position.x + (Math.random() - 0.5) * 0.4;
      this.positions[idx * 3 + 1] = position.y + (Math.random() - 0.5) * 0.4;
      this.positions[idx * 3 + 2] = position.z + (Math.random() - 0.5) * 0.4;
      this.velocities[idx * 3] = Math.cos(angle) * radial;
      this.velocities[idx * 3 + 1] = upward * power * 3;
      this.velocities[idx * 3 + 2] = Math.sin(angle) * radial;
      this.colors[idx * 3] = color.r;
      this.colors[idx * 3 + 1] = color.g;
      this.colors[idx * 3 + 2] = color.b;
      this.sizes[idx] = 0.06 + Math.random() * 0.14;
      this.alphas[idx] = 1;
      this.life[idx] = 0.45 + Math.random() * 0.55;
      this.maxLife[idx] = this.life[idx];
    }
    this.geometry.getAttribute('color').needsUpdate = true;
    this.geometry.getAttribute('aSize').needsUpdate = true;
    this.geometry.getAttribute('position').needsUpdate = true;
    this.geometry.getAttribute('aAlpha').needsUpdate = true;
  }

  update(dt) {
    let active = false;
    for (let i = 0; i < this.count; i += 1) {
      if (this.life[i] <= 0) continue;
      active = true;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.alphas[i] = 0;
        this.positions[i * 3 + 1] = -100;
        continue;
      }
      this.velocities[i * 3 + 1] -= 4.5 * dt * this.maxLife[i];
      this.velocities[i * 3] *= 1 - 0.55 * dt;
      this.velocities[i * 3 + 2] *= 1 - 0.55 * dt;
      this.positions[i * 3] += this.velocities[i * 3] * dt;
      this.positions[i * 3 + 1] += this.velocities[i * 3 + 1] * dt;
      this.positions[i * 3 + 2] += this.velocities[i * 3 + 2] * dt;
      this.alphas[i] = Math.max(0, this.life[i] / this.maxLife[i]);
    }
    if (active) {
      this.geometry.getAttribute('position').needsUpdate = true;
      this.geometry.getAttribute('aAlpha').needsUpdate = true;
    }
  }

  clear() {
    for (let i = 0; i < this.count; i += 1) {
      this.life[i] = 0;
      this.alphas[i] = 0;
      this.positions[i * 3 + 1] = -100;
    }
    this.geometry.getAttribute('aAlpha').needsUpdate = true;
    this.geometry.getAttribute('position').needsUpdate = true;
  }
}
