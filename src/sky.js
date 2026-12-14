import * as THREE from 'three';
import { canvasTexture, mulberry32, rngRange } from './utils.js';

export const SUN_POSITION = new THREE.Vector3(40, 245, 2660);
export const SUN_DIRECTION = SUN_POSITION.clone().normalize();

export function createSky(scene, renderer, quality = 'high') {
  scene.background = new THREE.Color(0x070512);
  scene.fog = new THREE.FogExp2(0x170e2c, quality === 'low' ? 0.00145 : 0.00125);

  const skyUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: SUN_DIRECTION.clone() },
    uHorizon: { value: new THREE.Color(0xff3b81) },
    uMid: { value: new THREE.Color(0x431246) },
    uTop: { value: new THREE.Color(0x05030d) }
  };

  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vWorld;
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uHorizon;
      uniform vec3 uMid;
      uniform vec3 uTop;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
                   mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        vec3 dir = normalize(vWorld - cameraPosition);
        float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
        float horizonBand = smoothstep(0.32, 0.58, h);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.44, 0.68, h));
        col = mix(col, uTop, smoothstep(0.62, 1.0, h));

        // 远处合成波余晖
        float glow = pow(max(0.0, dot(dir, uSunDir)), 12.0);
        col += vec3(1.0, 0.24, 0.35) * glow * 0.34;
        float lowHaze = exp(-max(0.0, dir.y) * 13.0);
        col += vec3(0.82, 0.12, 0.35) * lowHaze * 0.17;

        // 低频云带与薄雾
        float clouds = noise(vec2(atan(dir.z, dir.x) * 2.7 + uTime * 0.003, dir.y * 15.0));
        clouds += noise(vec2(atan(dir.z, dir.x) * 6.1 - uTime * 0.002, dir.y * 31.0)) * 0.5;
        float cloudMask = smoothstep(0.68, 1.25, clouds) * smoothstep(0.02, 0.28, dir.y) * (1.0 - smoothstep(0.42, 0.8, dir.y));
        col = mix(col, vec3(0.26, 0.11, 0.32), cloudMask * 0.36);

        // 星点只在较高天空出现
        vec2 starUV = floor((dir.xz / max(dir.y, 0.12)) * 470.0);
        float star = step(0.9972, hash21(starUV)) * smoothstep(0.22, 0.55, dir.y);
        star *= 0.55 + 0.45 * sin(uTime * 1.7 + hash21(starUV + 3.0) * 20.0);
        col += vec3(0.78, 0.9, 1.0) * star;

        gl_FragColor = vec4(col, 1.0);
      }
    `
  });

  const sky = new THREE.Mesh(new THREE.SphereGeometry(3150, 36, 24), skyMat);
  sky.frustumCulled = false;
  sky.renderOrder = -20;
  scene.add(sky);

  const stars = buildStars(quality === 'low' ? 360 : 680);
  scene.add(stars);

  const sunGroup = new THREE.Group();
  sunGroup.position.copy(SUN_POSITION);
  scene.add(sunGroup);

  const sunUniforms = {
    uTime: { value: 0 }
  };
  const sunMat = new THREE.ShaderMaterial({
    uniforms: sunUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec2 vUv;
      uniform float uTime;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float edge = 1.0 - smoothstep(0.985, 1.0, r);
        float y = clamp(p.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 hot = vec3(1.0, 0.78, 0.26);
        vec3 rose = vec3(1.0, 0.12, 0.42);
        vec3 col = mix(rose, hot, smoothstep(0.15, 0.92, y));
        col += vec3(1.0, 0.55, 0.22) * pow(1.0 - r, 2.4) * 0.7;
        // 下半部像磁带一样被水平切开
        float lower = 1.0 - smoothstep(-0.88, 0.08, p.y);
        float stripe = step(0.38, fract((p.y + 0.88) * 24.0 - uTime * 0.007));
        float mask = mix(1.0, stripe * 0.72 + 0.28, lower);
        gl_FragColor = vec4(col * 1.02, edge * mask);
      }
    `
  });
  const sunDisc = new THREE.Mesh(new THREE.PlaneGeometry(460, 460), sunMat);
  sunDisc.renderOrder = -15;
  sunGroup.add(sunDisc);

  const haloMaterial = new THREE.MeshBasicMaterial({
    color: 0xff3b9b,
    transparent: true,
    opacity: 0.12,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false
  });
  const halo1 = new THREE.Mesh(new THREE.RingGeometry(236, 242, 128), haloMaterial);
  const halo2 = new THREE.Mesh(new THREE.RingGeometry(258, 261, 128), haloMaterial.clone());
  halo2.material.opacity = 0.055;
  halo2.material.color.setHex(0x8d54ff);
  halo1.position.z = -2;
  halo2.position.z = -3;
  sunGroup.add(halo1, halo2);

  const ridges = buildRidges(quality);
  scene.add(ridges);

  const environment = createEnvironment(renderer);
  scene.environment = environment;

  const hemi = new THREE.HemisphereLight(0x8159ff, 0x062120, 1.18);
  scene.add(hemi);
  const sunset = new THREE.DirectionalLight(0xff8b5c, 1.52);
  sunset.position.set(70, 150, 310);
  scene.add(sunset);
  const fill = new THREE.DirectionalLight(0x2fd8c9, 0.52);
  fill.position.set(-120, 65, -80);
  scene.add(fill);
  const ambient = new THREE.AmbientLight(0x301b4c, 0.38);
  scene.add(ambient);

  return {
    sky,
    sunGroup,
    sunDisc,
    environment,
    sunUniforms,
    skyUniforms,
    update(camera, time) {
      skyUniforms.uTime.value = time;
      sunUniforms.uTime.value = time;
      // 远处天体按相机朝向做屏幕对齐，始终保持圆盘和光环的正面朝向。
      sunGroup.quaternion.copy(camera.quaternion);
      // 天体仍固定在远方，不随相机位移。
    },
    dispose() {
      sky.geometry.dispose();
      skyMat.dispose();
      sunDisc.geometry.dispose();
      sunMat.dispose();
      halo1.geometry.dispose();
      halo1.material.dispose();
      halo2.material.dispose();
      stars.geometry.dispose();
      stars.material.dispose();
      environment.dispose();
    }
  };
}

function buildStars(count) {
  const rng = mulberry32(90210);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const color = new THREE.Color();
  for (let i = 0; i < count; i += 1) {
    const theta = rngRange(rng, 0, Math.PI * 2);
    const y = rngRange(rng, 0.12, 0.92);
    const r = Math.sqrt(1 - y * y);
    const radius = rngRange(rng, 2050, 2500);
    positions[i * 3] = Math.cos(theta) * r * radius;
    positions[i * 3 + 1] = y * radius;
    positions[i * 3 + 2] = Math.sin(theta) * r * radius;
    color.set(rng() > 0.82 ? 0xff7ac8 : rng() > 0.5 ? 0x79f8ff : 0xf5e8ff);
    color.multiplyScalar(rngRange(rng, 0.38, 1));
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const material = new THREE.PointsMaterial({
    size: 2.4,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 0.82,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = -19;
  return points;
}

function ridgeGeometry(z, base, peaks, colorMaterial) {
  const positions = [];
  for (let i = 0; i < peaks.length - 1; i += 1) {
    const x0 = peaks[i][0];
    const y0 = peaks[i][1];
    const x1 = peaks[i + 1][0];
    const y1 = peaks[i + 1][1];
    positions.push(x0, base, z, x1, base, z, x1, y1, z);
    positions.push(x0, base, z, x1, y1, z, x0, y0, z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return new THREE.Mesh(g, colorMaterial);
}

function buildRidges(quality) {
  const group = new THREE.Group();
  const rng = mulberry32(7741);
  const layers = [
    { z: 2250, base: -10, min: 44, max: 120, count: 25, color: 0x150c2b, opacity: 1 },
    { z: 2050, base: -12, min: 22, max: 86, count: 30, color: 0x0c0a22, opacity: 1 },
    { z: 1850, base: -18, min: 10, max: 58, count: 38, color: 0x080719, opacity: 1 }
  ];
  layers.forEach((layer, index) => {
    const peaks = [];
    for (let i = 0; i <= layer.count; i += 1) {
      const x = -1800 + (3600 * i) / layer.count;
      const centerBias = 1 - Math.min(1, Math.abs(x) / 1400);
      const h = rngRange(rng, layer.min, layer.max) * (0.6 + centerBias * 0.55);
      peaks.push([x, h + (i % 2) * 7]);
    }
    const mat = new THREE.MeshBasicMaterial({ color: layer.color, fog: false, side: THREE.DoubleSide });
    group.add(ridgeGeometry(layer.z, layer.base, peaks, mat));
    if (quality !== 'low' && index < 2) {
      const points = [];
      peaks.forEach(([x, y]) => points.push(new THREE.Vector3(x, y + 1.3, layer.z)));
      const lineMat = new THREE.LineBasicMaterial({
        color: index === 0 ? 0x4a235e : 0x13758a,
        transparent: true,
        opacity: index === 0 ? 0.34 : 0.18,
        fog: false
      });
      group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), lineMat));
    }
  });
  return group;
}

function createEnvironment(renderer) {
  const tex = canvasTexture(1024, 512, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#010109');
    grad.addColorStop(0.36, '#170923');
    grad.addColorStop(0.53, '#6b1b52');
    grad.addColorStop(0.6, '#d33a66');
    grad.addColorStop(0.64, '#1a1128');
    grad.addColorStop(0.8, '#070d15');
    grad.addColorStop(1, '#020309');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    const sun = ctx.createRadialGradient(w * 0.51, h * 0.57, 4, w * 0.51, h * 0.57, w * 0.14);
    sun.addColorStop(0, 'rgba(255,240,177,1)');
    sun.addColorStop(0.24, 'rgba(255,150,83,.78)');
    sun.addColorStop(0.55, 'rgba(255,50,137,.22)');
    sun.addColorStop(1, 'rgba(255,50,137,0)');
    ctx.fillStyle = sun;
    ctx.fillRect(w * 0.3, h * 0.35, w * 0.4, h * 0.4);
    for (let i = 0; i < 26; i += 1) {
      const x = Math.random() * w;
      const y = h * (0.52 + Math.random() * 0.18);
      ctx.fillStyle = i % 3 ? 'rgba(40,240,255,.22)' : 'rgba(255,67,158,.24)';
      ctx.fillRect(x, y, 8 + Math.random() * 54, 1 + Math.random() * 2);
    }
  });
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const env = pmrem.fromEquirectangular(tex).texture;
  tex.dispose();
  pmrem.dispose();
  return env;
}
