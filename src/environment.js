import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { CONFIG, PALETTE } from './config.js';
import {
  TAU, canvasTexture, clamp, glowTexture, makeLabelTexture, mulberry32, pick,
  rngRange, seededNoise
} from './utils.js';

const UP = new THREE.Vector3(0, 1, 0);
const NEON_SIGNS = ['夜行', '充电站', '数据花田', '拉面·充电', '光电', '零排放', '雨巷', '电子向日葵'];
const WINDOW_COLORS = [0x2af6ff, 0xffb44b, 0xff3b9d, 0xffe39d, 0x6d7cff];

export function createEnvironment(scene, renderer, track, quality = 'high') {
  const rng = mulberry32(7717);
  const group = new THREE.Group();
  group.name = 'NewAurelia';
  scene.add(group);

  const textures = makeEnvironmentTextures();
  const water = buildWater(scene, quality);
  const fields = buildTerrain(group, track, textures.ground);
  const road = buildRoad(group, track, textures.asphalt, rng);
  buildRailsAndLights(group, track, rng);
  const flowers = buildFlowers(group, track, quality, rng);
  buildFireflies(group, track, quality);
  const city = buildCity(group, track, quality, rng);
  const citadel = buildCitadel(group, track, quality, rng);
  const props = buildProps(group, track, rng);
  const pickups = buildPickups(group, track);
  const airTraffic = buildAirTraffic(group, rng);
  const turbines = buildTurbines(group, track);

  const tmp = new THREE.Vector3();
  const update = (dt, time, playerPosition, playerProgress) => {
    water.material.uniforms.uTime.value = time;
    water.material.uniforms.uCamera.value.copy(playerPosition);
    citadel.update(time);
    airTraffic.update(time);
    pickups.update(time);
    props.update(time);
    if (group.userData.fireflyTick) group.userData.fireflyTick(time);
    turbines.forEach((turbine) => {
      turbine.rotor.rotation.z = time * turbine.speed;
    });
    // 数据雨/薄雾的近场变化只在玩家附近可见，由主循环的雨系统承接。
    tmp.copy(playerPosition);
  };

  return {
    group,
    water,
    road,
    fields,
    city,
    citadel,
    pickups,
    flowers: flowers.mesh,
    flowerStats: flowers.stats,
    update,
    textures
  };
}

function makeEnvironmentTextures() {
  const asphalt = canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#222c3b';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 5200; i += 1) {
      const x = Math.random() * w;
      const y = Math.random() * h;
      const a = Math.random() * 0.14;
      ctx.fillStyle = Math.random() > 0.6 ? `rgba(130,164,187,${a + 0.05})` : `rgba(1,4,12,${a + 0.1})`;
      ctx.fillRect(x, y, 1 + Math.random() * 3, 1 + Math.random() * 2);
    }
    for (let i = 0; i < 22; i += 1) {
      const x = Math.random() * w;
      const y = Math.random() * h;
      const r = 18 + Math.random() * 80;
      const grad = ctx.createRadialGradient(x, y, 2, x, y, r);
      grad.addColorStop(0, 'rgba(55,100,125,.15)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    ctx.strokeStyle = 'rgba(80,190,205,.11)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 22; i += 1) {
      ctx.beginPath();
      const y = Math.random() * h;
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(w * 0.3, y + 15, w * 0.65, y - 9, w, y + 7);
      ctx.stroke();
    }
  }, { repeat: [1.8, 1] });

  const ground = canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#081713';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 3200; i += 1) {
      const x = Math.random() * w;
      const y = Math.random() * h;
      ctx.fillStyle = Math.random() > 0.82 ? 'rgba(26,110,84,.32)' : 'rgba(3,14,13,.45)';
      ctx.fillRect(x, y, 1 + Math.random() * 4, 1 + Math.random() * 3);
    }
    for (let i = 0; i < 40; i += 1) {
      const x = Math.random() * w;
      const y = Math.random() * h;
      const grad = ctx.createRadialGradient(x, y, 0, x, y, 18 + Math.random() * 40);
      grad.addColorStop(0, 'rgba(33,117,83,.16)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(x - 60, y - 60, 120, 120);
    }
  }, { repeat: [3, 1] });

  return { asphalt, ground };
}

function buildWater(scene, quality) {
  const shader = {
    name: 'WetlandReflector',
    uniforms: {
      color: { value: null },
      tDiffuse: { value: null },
      textureMatrix: { value: null },
      uTime: { value: 0 },
      uCamera: { value: new THREE.Vector3() }
    },
    vertexShader: /* glsl */ `
      uniform mat4 textureMatrix;
      varying vec4 vUv;
      varying vec3 vWorld;
      varying float vDepth;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vUv = textureMatrix * world;
        vec4 mv = viewMatrix * world;
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D tDiffuse;
      uniform vec3 color;
      uniform float uTime;
      varying vec4 vUv;
      varying vec3 vWorld;
      varying float vDepth;

      void main() {
        vec2 wobble = vec2(
          sin(vWorld.z * 0.34 + uTime * 1.85) + sin(vWorld.x * 0.19 - uTime * 1.15),
          cos(vWorld.x * 0.27 - uTime * 1.65) + cos(vWorld.z * 0.23 + uTime * 1.05)
        ) * 0.00115;
        vec4 uv = vUv;
        uv.xy += wobble * uv.w;
        vec3 refl = texture2DProj(tDiffuse, uv).rgb;
        vec3 deep = vec3(0.004, 0.016, 0.033);
        float fresnel = 0.46;
        vec3 col = mix(deep, refl * vec3(0.86, 0.91, 1.05), fresnel);
        float band = sin(vWorld.z * 2.1 + sin(vWorld.x * 0.45) * 1.7 - uTime * 2.3);
        float glint = smoothstep(0.84, 1.0, band) * 0.075;
        col += vec3(0.12, 0.75, 0.82) * glint;
        float magenta = smoothstep(0.7, 1.0, sin(vWorld.x * 0.035 + vWorld.z * 0.012 + uTime * 0.14));
        col += vec3(0.28, 0.04, 0.18) * magenta * 0.15;
        float fog = 1.0 - exp(-vDepth * 0.00145);
        col = mix(col, vec3(0.07, 0.04, 0.13), fog * 0.65);
        gl_FragColor = vec4(col, 1.0);
      }
    `
  };

  const size = quality === 'low' ? 256 : quality === 'medium' ? 384 : 512;
  const water = new Reflector(new THREE.PlaneGeometry(3200, 3200, 1, 1), {
    clipBias: 0.003,
    textureWidth: size,
    textureHeight: size,
    color: 0x16304d,
    multisample: 0,
    shader
  });
  water.name = 'CoolantWetland';
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, -1.42, 780);
  water.material.uniforms.uTime.value = 0;
  water.material.fog = false;
  water.renderOrder = -2;
  // 镜像 pass 只在主画面前更新。移动端隔帧刷新：反射仍然连续，
  // 但把整场景第二次绘制的开销减半。
  const reflectionInterval = quality === 'high' ? 1 : quality === 'medium' ? 2 : 3;
  const renderReflection = water.onBeforeRender;
  let reflectionFrame = 0;
  water.onBeforeRender = function onBeforeRender(renderer, scene, camera) {
    reflectionFrame += 1;
    if (reflectionFrame % reflectionInterval !== 0) return;
    renderReflection.call(this, renderer, scene, camera);
  };
  scene.add(water);
  return water;
}

function buildTerrain(group, track, groundTexture) {
  const landMat = new THREE.MeshStandardMaterial({
    color: 0xd5eadf,
    map: groundTexture,
    roughness: 0.9,
    metalness: 0.16,
    envMapIntensity: 0.3
  });
  const shoreMat = new THREE.MeshStandardMaterial({
    color: 0x4c6256,
    map: groundTexture,
    roughness: 0.82,
    metalness: 0.24,
    envMapIntensity: 0.5
  });
  const ledgeMat = new THREE.MeshStandardMaterial({
    color: 0x171c25,
    roughness: 0.54,
    metalness: 0.65,
    envMapIntensity: 0.7
  });

  // 起点两侧花田陆地；左侧留出湿地的水面开口。
  const right = makeTerrainRibbon(track, 0, 500, 5.2, 34, landMat, 3);
  const leftA = makeTerrainRibbon(track, 0, 176, -34, -5.2, landMat, 3);
  const leftB = makeTerrainRibbon(track, 331, 500, -34, -5.2, landMat, 3);
  group.add(right, leftA, leftB);

  // 湿地岸线 / 远处浅滩
  const farBank = makeTerrainRibbon(track, 70, 356, -48, -34, shoreMat, 4);
  farBank.position.y -= 0.14;
  group.add(farBank);

  // 抬高路堤的侧壁，避免看到道路漂浮在地面上方。
  const curbL = makeSideWall(track, 0, 500, -5.2, ledgeMat);
  const curbR = makeSideWall(track, 0, 500, 5.2, ledgeMat);
  group.add(curbL, curbR);

  // 高架段下方的承台和桥墩由 buildRailsAndLights 补充。
  return { right, leftA, leftB, farBank };
}

function makeTerrainRibbon(track, s0, s1, lat0, lat1, material, rows = 3) {
  const step = 4;
  const cols = rows;
  const positions = [];
  const uvs = [];
  const indices = [];
  let row = 0;
  for (let s = s0; s <= s1 + 0.01; s += step) {
    const ss = Math.min(s, s1);
    const frame = track.sampleAt(ss);
    for (let j = 0; j <= cols; j += 1) {
      const u = j / cols;
      const lat = lat0 + (lat1 - lat0) * u;
      const ridge = (seededNoise(ss * 0.09, lat * 0.17, 31) - 0.5) * 0.16;
      const rise = Math.max(0, Math.abs(lat) - 8) * 0.003;
      positions.push(
        frame.position.x + frame.right.x * lat,
        frame.position.y - 0.1 + ridge + rise,
        frame.position.z + frame.right.z * lat
      );
      uvs.push(u, ss / 20);
    }
    if (row > 0) {
      const base = row * (cols + 1);
      const prev = (row - 1) * (cols + 1);
      for (let j = 0; j < cols; j += 1) {
        const a = prev + j;
        const b = prev + j + 1;
        const c = base + j + 1;
        const d = base + j;
        indices.push(a, d, c, a, c, b);
      }
    }
    row += 1;
    if (ss >= s1) break;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = false;
  return mesh;
}

function makeSideWall(track, s0, s1, lateral, material) {
  const step = 4;
  const positions = [];
  const indices = [];
  let row = 0;
  for (let s = s0; s <= s1 + 0.01; s += step) {
    const ss = Math.min(s, s1);
    const frame = track.sampleAt(ss);
    const x = frame.position.x + frame.right.x * lateral;
    const z = frame.position.z + frame.right.z * lateral;
    positions.push(x, frame.position.y - 0.08, z, x, frame.position.y - 1.65, z);
    if (row > 0) {
      const i = (row - 1) * 2;
      indices.push(i, i + 2, i + 3, i, i + 3, i + 1);
    }
    row += 1;
    if (ss >= s1) break;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.material.side = THREE.DoubleSide;
  return mesh;
}

function ribbonGeometry(track, s0, s1, lateral, width, lift = 0, step = 3) {
  const positions = [];
  const uvs = [];
  const indices = [];
  let row = 0;
  for (let s = s0; s <= s1 + 0.01; s += step) {
    const ss = Math.min(s, s1);
    const frame = track.sampleAt(ss);
    for (let side = 0; side < 2; side += 1) {
      const lat = lateral + (side === 0 ? -width / 2 : width / 2);
      positions.push(
        frame.position.x + frame.right.x * lat,
        frame.position.y + lift,
        frame.position.z + frame.right.z * lat
      );
      uvs.push(side, ss / 10);
    }
    if (row > 0) {
      const i = (row - 1) * 2;
      indices.push(i, i + 2, i + 3, i, i + 3, i + 1);
    }
    row += 1;
    if (ss >= s1) break;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function buildRoad(group, track, roadTexture, rng) {
  const roadMat = new THREE.MeshStandardMaterial({
    color: 0xbfc8d2,
    map: roadTexture,
    bumpMap: roadTexture,
    bumpScale: 0.085,
    metalness: 0.24,
    roughness: 0.48,
    envMapIntensity: 0.31
  });
  const roadGeometry = makeRoadGeometry(track, 0, track.length - 3, 9.0, 0.02);
  const road = new THREE.Mesh(roadGeometry, roadMat);
  road.name = 'WetCauseway';
  road.receiveShadow = false;
  group.add(road);

  const shoulderMat = new THREE.MeshStandardMaterial({
    color: 0x24262e,
    map: roadTexture,
    roughness: 0.62,
    metalness: 0.2,
    envMapIntensity: 0.24
  });
  const shoulderL = new THREE.Mesh(ribbonGeometry(track, 0, track.length - 3, -5.15, 1.25, -0.01, 4), shoulderMat);
  const shoulderR = new THREE.Mesh(ribbonGeometry(track, 0, track.length - 3, 5.15, 1.25, -0.01, 4), shoulderMat);
  group.add(shoulderL, shoulderR);

  const cyanMat = new THREE.MeshBasicMaterial({
    color: 0x3ef4ff,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false
  });
  const amberMat = new THREE.MeshBasicMaterial({
    color: 0xffb340,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false
  });
  group.add(new THREE.Mesh(ribbonGeometry(track, 0, track.length - 3, -4.22, 0.095, 0.045, 2.1), cyanMat));
  group.add(new THREE.Mesh(ribbonGeometry(track, 0, track.length - 3, 4.22, 0.095, 0.045, 2.1), cyanMat));

  // 车道虚线：单实例批次，避免几百次 draw call。
  const dashCount = Math.floor((track.length - 10) / 8);
  const dashGeo = new THREE.BoxGeometry(0.14, 0.018, 2.8);
  const dash = new THREE.InstancedMesh(dashGeo, amberMat.clone(), dashCount);
  dash.material.opacity = 0.62;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < dashCount; i += 1) {
    const s = 4 + i * 8;
    const frame = track.sampleAt(s);
    dummy.position.copy(frame.position).addScaledVector(UP, 0.045);
    dummy.rotation.set(0, frame.yaw, 0);
    dummy.updateMatrix();
    dash.setMatrixAt(i, dummy.matrix);
  }
  dash.instanceMatrix.needsUpdate = true;
  dash.frustumCulled = false;
  group.add(dash);

  // 路面箭头与路线编号，全部是 canvas 自绘。
  const arrowTex = canvasTexture(256, 512, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(83,247,255,.7)';
    ctx.shadowColor = '#28eaff';
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.moveTo(w / 2, 20);
    ctx.lineTo(w * 0.82, h * 0.54);
    ctx.lineTo(w * 0.62, h * 0.54);
    ctx.lineTo(w * 0.62, h - 24);
    ctx.lineTo(w * 0.38, h - 24);
    ctx.lineTo(w * 0.38, h * 0.54);
    ctx.lineTo(w * 0.18, h * 0.54);
    ctx.closePath();
    ctx.fill();
  });
  const arrowMat = new THREE.MeshBasicMaterial({
    map: arrowTex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  });
  [190, 420, 720, 900].forEach((s) => {
    const frame = track.sampleAt(s);
    const arrow = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 4.6), arrowMat);
    arrow.rotation.x = -Math.PI / 2;
    arrow.rotation.z = -frame.yaw;
    arrow.position.copy(frame.position).addScaledVector(UP, 0.055);
    group.add(arrow);
  });
  return road;
}

function makeRoadGeometry(track, s0, s1, width, lift = 0) {
  const step = 3;
  const half = width / 2;
  const positions = [];
  const uvs = [];
  const indices = [];
  let row = 0;
  for (let s = s0; s <= s1 + 0.01; s += step) {
    const ss = Math.min(s, s1);
    const frame = track.sampleAt(ss);
    const crown = Math.sin(((ss - s0) / 22) * Math.PI) * 0.012;
    for (let side = 0; side < 2; side += 1) {
      const lat = side === 0 ? -half : half;
      positions.push(
        frame.position.x + frame.right.x * lat,
        frame.position.y + lift + crown,
        frame.position.z + frame.right.z * lat
      );
      uvs.push(side, ss / 13);
    }
    if (row > 0) {
      const i = (row - 1) * 2;
      indices.push(i, i + 2, i + 3, i, i + 3, i + 1);
    }
    row += 1;
    if (ss >= s1) break;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function buildRailsAndLights(group, track, rng) {
  const postGeo = new THREE.BoxGeometry(0.16, 1.12, 0.16);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x2b3138, metalness: 0.78, roughness: 0.32 });
  const railGeo = new THREE.BoxGeometry(0.1, 0.08, 9.3);
  const railMat = new THREE.MeshStandardMaterial({
    color: 0x2d3d46,
    metalness: 0.82,
    roughness: 0.22,
    emissive: 0x0c3040,
    emissiveIntensity: 0.7
  });
  const segmentCount = Math.floor((track.length - 10) / 9);
  const posts = new THREE.InstancedMesh(postGeo, postMat, segmentCount * 2);
  const rails = new THREE.InstancedMesh(railGeo, railMat, segmentCount * 2);
  const dummy = new THREE.Object3D();
  let p = 0;
  for (let i = 0; i < segmentCount; i += 1) {
    const s = 5 + i * 9;
    for (let side = -1; side <= 1; side += 2) {
      const frame = track.sampleAt(s);
      dummy.position.copy(frame.position).addScaledVector(frame.right, side * 5.34);
      dummy.position.y += 0.56;
      dummy.rotation.set(0, frame.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      posts.setMatrixAt(p, dummy.matrix);
      dummy.position.copy(frame.position).addScaledVector(frame.right, side * 5.34);
      dummy.position.y += 0.94;
      dummy.rotation.set(0, frame.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      rails.setMatrixAt(p, dummy.matrix);
      p += 1;
    }
  }
  posts.instanceMatrix.needsUpdate = true;
  rails.instanceMatrix.needsUpdate = true;
  posts.frustumCulled = false;
  rails.frustumCulled = false;
  group.add(posts, rails);

  // 护栏顶部的连续青色光带。
  const stripMat = new THREE.MeshBasicMaterial({
    color: 0x25e5f2,
    transparent: true,
    opacity: 0.82,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false
  });
  group.add(new THREE.Mesh(ribbonGeometry(track, 2, track.length - 3, -5.36, 0.055, 1.02, 3), stripMat));
  group.add(new THREE.Mesh(ribbonGeometry(track, 2, track.length - 3, 5.36, 0.055, 1.02, 3), stripMat));

  // 桥墩：只在抬高路段出现。
  const pylonCount = 22;
  const pylonGeo = new THREE.CylinderGeometry(0.52, 0.86, 1, 8);
  const pylonMat = new THREE.MeshStandardMaterial({
    color: 0x171d28,
    metalness: 0.7,
    roughness: 0.34,
    emissive: 0x071820,
    emissiveIntensity: 1.2
  });
  const pylons = new THREE.InstancedMesh(pylonGeo, pylonMat, pylonCount);
  let pi = 0;
  for (let s = 510; s < track.length - 12 && pi < pylonCount; s += 25) {
    const frame = track.sampleAt(s);
    const h = Math.max(1.5, frame.position.y + 1.4);
    dummy.position.copy(frame.position);
    dummy.position.y = frame.position.y - h / 2;
    dummy.rotation.set(0, frame.yaw, 0);
    dummy.scale.set(1, h, 1);
    dummy.updateMatrix();
    pylons.setMatrixAt(pi, dummy.matrix);
    pi += 1;
  }
  pylons.instanceMatrix.needsUpdate = true;
  pylons.frustumCulled = false;
  group.add(pylons);

  // 路灯：杆、臂、灯头、灯晕分别批处理。
  const lampCount = 35;
  const poleGeo = new THREE.CylinderGeometry(0.065, 0.1, 5.5, 6);
  const armGeo = new THREE.BoxGeometry(0.7, 0.07, 0.07);
  const headGeo = new THREE.BoxGeometry(0.48, 0.12, 0.22);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x1c252c, metalness: 0.85, roughness: 0.28 });
  const headMat = new THREE.MeshBasicMaterial({ color: 0xffb85c, toneMapped: false });
  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, lampCount);
  const armInst = new THREE.InstancedMesh(armGeo, poleMat, lampCount);
  const headInst = new THREE.InstancedMesh(headGeo, headMat, lampCount);
  const glowPositions = [];
  const glowColors = [];
  for (let i = 0; i < lampCount; i += 1) {
    const s = 30 + i * 33;
    if (s > track.length - 20) break;
    const side = i % 2 === 0 ? -1 : 1;
    const frame = track.sampleAt(s);
    const lateral = side * 6.2;
    const base = new THREE.Vector3().copy(frame.position).addScaledVector(frame.right, lateral);
    dummy.position.set(base.x, frame.position.y + 2.75, base.z);
    dummy.rotation.set(0, frame.yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(i, dummy.matrix);
    const inward = -side;
    dummy.position.set(
      base.x + frame.right.x * inward * 0.32,
      frame.position.y + 5.46,
      base.z + frame.right.z * inward * 0.32
    );
    dummy.rotation.set(0, frame.yaw, 0);
    dummy.updateMatrix();
    armInst.setMatrixAt(i, dummy.matrix);
    const headPos = new THREE.Vector3(
      base.x + frame.right.x * inward * 0.84,
      frame.position.y + 5.38,
      base.z + frame.right.z * inward * 0.84
    );
    dummy.position.copy(headPos);
    dummy.rotation.set(0, frame.yaw, 0);
    dummy.updateMatrix();
    headInst.setMatrixAt(i, dummy.matrix);
    glowPositions.push(headPos.x, headPos.y, headPos.z);
    const c = i % 3 === 0 ? PALETTE.cyan : PALETTE.amber;
    const color = new THREE.Color(c);
    glowColors.push(color.r, color.g, color.b);
  }
  poleInst.instanceMatrix.needsUpdate = true;
  armInst.instanceMatrix.needsUpdate = true;
  headInst.instanceMatrix.needsUpdate = true;
  poleInst.frustumCulled = false;
  armInst.frustumCulled = false;
  headInst.frustumCulled = false;
  group.add(poleInst, armInst, headInst);

  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.Float32BufferAttribute(glowPositions, 3));
  glowGeo.setAttribute('color', new THREE.Float32BufferAttribute(glowColors, 3));
  const glowMat = new THREE.PointsMaterial({
    size: 2.4,
    map: glowTexture(128),
    transparent: true,
    opacity: 0.65,
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
    toneMapped: false
  });
  const glows = new THREE.Points(glowGeo, glowMat);
  glows.frustumCulled = false;
  group.add(glows);
}

function makePetalGeometry(radius = 0.02) {
  const verts = [];
  const indices = [];
  const segments = 10;
  // 单片花瓣：一条很薄的布，尖端向上。位于本地 XY 平面。
  const outline = [
    [0, 0.08], [-0.055, 0.16], [-0.075, 0.31], [-0.045, 0.43],
    [0, 0.47], [0.045, 0.43], [0.075, 0.31], [0.055, 0.16]
  ];
  outline.forEach(([x, y]) => verts.push(x, y, 0, x * 0.85, y, radius));
  for (let i = 1; i < outline.length - 1; i += 1) {
    indices.push(0, i, i + 1);
  }
  for (let i = 1; i < outline.length - 1; i += 1) {
    indices.push(outline.length + 0, outline.length + i + 1, outline.length + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function buildFlowerGeometry() {
  // 手工合并各向花瓣/花盘/花茎，保留材质分组。
  const geometry = new THREE.BufferGeometry();
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  const groups = [];
  const materialSlots = 6;
  const counts = new Array(materialSlots).fill(0);
  let indexCount = 0;
  const headY = 1.55;
  const petal = makePetalGeometry();
  const petalPos = petal.getAttribute('position');
  const petalNormal = petal.getAttribute('normal');
  const petalIndex = petal.getIndex();

  function addGroup(count, materialIndex) {
    if (count <= 0) return;
    const last = groups[groups.length - 1];
    if (last && last.materialIndex === materialIndex && last.start + last.count === indexCount) {
      last.count += count;
    } else {
      groups.push({ start: indexCount, count, materialIndex });
    }
    indexCount += count;
    counts[materialIndex] += count;
  }

  function pushGeometry(srcPositions, srcNormals, srcIndices, matIndex, transform) {
    const offset = positions.length / 3;
    for (let i = 0; i < srcPositions.count; i += 1) {
      const v = new THREE.Vector3().fromBufferAttribute(srcPositions, i).applyMatrix4(transform);
      positions.push(v.x, v.y, v.z);
      normals.push(0, 0, 1);
      uvs.push(0.5, 0.5);
    }
    const count = srcIndices.count;
    for (let i = 0; i < count; i += 1) indices.push(offset + srcIndices.getX(i));
    addGroup(count, matIndex);
  }

  // 相同的材质相邻成组，15 片花瓣最终只产生 2 个绘制组。
  for (let parity = 0; parity < 2; parity += 1) {
    for (let i = parity; i < 15; i += 2) {
      const angle = (i / 15) * TAU;
      const m = new THREE.Matrix4()
        .makeTranslation(0, headY, 0.012)
        .multiply(new THREE.Matrix4().makeRotationZ(angle));
      pushGeometry(petalPos, petalNormal, petalIndex, parity, m);
    }
  }
  for (let i = 0; i < 10; i += 1) {
    const angle = (i / 10) * TAU + 0.14;
    const small = new THREE.Matrix4().makeScale(0.65, 0.65, 1);
    const m = new THREE.Matrix4()
      .makeTranslation(0, headY + 0.06, 0.04)
      .multiply(new THREE.Matrix4().makeRotationZ(angle))
      .multiply(small);
    pushGeometry(petalPos, petalNormal, petalIndex, 1, m);
  }

  const disc = new THREE.CylinderGeometry(0.165, 0.165, 0.065, 18);
  disc.rotateX(Math.PI / 2);
  disc.translate(0, headY, 0.07);
  const discP = disc.getAttribute('position');
  const discI = disc.getIndex();
  const discOffset = positions.length / 3;
  for (let i = 0; i < discP.count; i += 1) {
    positions.push(discP.getX(i), discP.getY(i), discP.getZ(i));
    normals.push(0, 0, 1);
    uvs.push(0.5, 0.5);
  }
  for (let i = 0; i < discI.count; i += 1) indices.push(discOffset + discI.getX(i));
  addGroup(discI.count, 2);

  const core = new THREE.IcosahedronGeometry(0.1, 1);
  core.translate(0, headY, 0.115);
  const coreP = core.getAttribute('position');
  const coreI = core.getIndex();
  const coreOffset = positions.length / 3;
  for (let i = 0; i < coreP.count; i += 1) {
    positions.push(coreP.getX(i), coreP.getY(i), coreP.getZ(i));
    normals.push(0, 0, 1);
    uvs.push(0.5, 0.5);
  }
  const coreIndexCount = coreI ? coreI.count : coreP.count;
  for (let i = 0; i < coreIndexCount; i += 1) {
    indices.push(coreOffset + (coreI ? coreI.getX(i) : i));
  }
  addGroup(coreIndexCount, 3);

  // 茎与两片叶子：看似低模、近看仍成立。
  const stem = new THREE.CylinderGeometry(0.024, 0.035, headY, 6);
  stem.translate(0, headY / 2, 0);
  const stemP = stem.getAttribute('position');
  const stemI = stem.getIndex();
  const stemOffset = positions.length / 3;
  for (let i = 0; i < stemP.count; i += 1) {
    positions.push(stemP.getX(i), stemP.getY(i), stemP.getZ(i));
    normals.push(0, 1, 0);
    uvs.push(0.5, 0.5);
  }
  for (let i = 0; i < stemI.count; i += 1) indices.push(stemOffset + stemI.getX(i));
  addGroup(stemI.count, 4);

  for (const side of [-1, 1]) {
    const leaf = new THREE.PlaneGeometry(0.5, 0.19);
    leaf.rotateY(side * 0.8);
    leaf.rotateZ(side * 0.52);
    leaf.translate(side * 0.18, 0.72, 0.02);
    const lp = leaf.getAttribute('position');
    const li = leaf.getIndex();
    const lo = positions.length / 3;
    for (let i = 0; i < lp.count; i += 1) {
      positions.push(lp.getX(i), lp.getY(i), lp.getZ(i));
      normals.push(0, 0, 1);
      uvs.push(0.5, 0.5);
    }
    for (let i = 0; i < li.count; i += 1) indices.push(lo + li.getX(i));
    addGroup(li.count, 5);
  }

  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  groups.forEach((g) => geometry.addGroup(g.start, g.count, g.materialIndex));
  geometry.computeBoundingSphere();
  return geometry;
}

function buildFlowers(group, track, quality, rng) {
  const geometry = buildFlowerGeometry();
  const flowerMaterials = [];
  const petalA = new THREE.MeshStandardMaterial({
    color: 0xffa320, emissive: 0xff8b1c, emissiveIntensity: 1.8,
    roughness: 0.48, metalness: 0.08, side: THREE.DoubleSide
  });
  const petalB = new THREE.MeshStandardMaterial({
    color: 0xffc72e, emissive: 0xff981f, emissiveIntensity: 1.35,
    roughness: 0.52, metalness: 0.06, side: THREE.DoubleSide
  });
  const centerMat = new THREE.MeshStandardMaterial({
    color: 0x1a0b05, emissive: 0x4a1905, emissiveIntensity: 0.55, roughness: 0.8
  });
  const bloomMat = new THREE.MeshBasicMaterial({ color: 0xffcf71, toneMapped: false });
  const stemMat = new THREE.MeshStandardMaterial({
    color: 0x0a2c22, emissive: 0x0c3e2e, emissiveIntensity: 0.38, roughness: 0.7, metalness: 0.18
  });
  const leafMat = new THREE.MeshStandardMaterial({
    color: 0x103c2d, emissive: 0x0d4a37, emissiveIntensity: 0.34, roughness: 0.66, side: THREE.DoubleSide
  });
  flowerMaterials.push(petalA, petalB, centerMat, bloomMat, stemMat, leafMat);

  const placements = [];
  const laneStep = 2.15;
  for (let side = -1; side <= 1; side += 2) {
    for (let s = 6; s < 492; s += laneStep) {
      if (side === -1 && s > 174 && s < 334) continue;
      const rows = side === -1 && s > 300 ? 3 : 5;
      for (let r = 0; r < rows; r += 1) {
        if (rng() < (r > 2 ? 0.28 : 0.12)) continue;
        const lat = side * (6.35 + r * 2.75 + rngRange(rng, -0.85, 0.85));
        const ss = s + rngRange(rng, -0.8, 0.8);
        const frame = track.sampleAt(ss);
        const pos = new THREE.Vector3().copy(frame.position).addScaledVector(frame.right, lat);
        const y = frame.position.y - 0.06 + Math.abs(lat) * 0.004;
        const facing = frame.right.clone().multiplyScalar(-side).addScaledVector(frame.tangent, rngRange(rng, -0.55, 0.55));
        const yaw = Math.atan2(facing.x, facing.z);
        const tilt = rngRange(rng, 0.06, 0.24);
        placements.push({
          pos: new THREE.Vector3(pos.x, y, pos.z),
          yaw,
          tilt,
          scale: rngRange(rng, 0.82, 1.22),
          bank: side < 0 ? 'left' : 'right'
        });
      }
    }
  }
  // 湿地对岸的花海剪影，与倒影一起构成层次。
  for (let i = 0; i < 90; i += 1) {
    const ss = rngRange(rng, 170, 345);
    const frame = track.sampleAt(ss);
    const lat = -rngRange(rng, 35, 49);
    const pos = new THREE.Vector3().copy(frame.position).addScaledVector(frame.right, lat);
    placements.push({
      pos: new THREE.Vector3(pos.x, frame.position.y - 0.14, pos.z),
      yaw: rngRange(rng, 0, TAU),
      tilt: rngRange(rng, 0.05, 0.2),
      scale: rngRange(rng, 0.72, 1.05),
      bank: 'far'
    });
  }

  // 左右花田分别做分层抽样：既保证道路两侧都有足够花量，也沿整段
  // 花海均匀取样，避免“先左后右”的构造顺序导致某侧被截空。
  const byBank = {
    left: placements.filter((item) => item.bank === 'left'),
    right: placements.filter((item) => item.bank === 'right'),
    far: placements.filter((item) => item.bank === 'far')
  };
  const desired = quality === 'high' ? 1000 : quality === 'medium' ? 860 : 640;
  const farTarget = Math.min(byBank.far.length, Math.round(desired * 0.08));
  const sideTarget = Math.floor((desired - farTarget) / 2);
  const sampleEvenly = (source, target) => {
    if (target >= source.length) return source.slice();
    const result = [];
    const stride = source.length / target;
    for (let i = 0; i < target; i += 1) {
      const center = (i + 0.5) * stride;
      const jitter = (rng() - 0.5) * stride * 0.45;
      result.push(source[Math.max(0, Math.min(source.length - 1, Math.floor(center + jitter)))]);
    }
    return result;
  };
  const selected = [
    ...sampleEvenly(byBank.left, sideTarget),
    ...sampleEvenly(byBank.right, sideTarget),
    ...sampleEvenly(byBank.far, farTarget)
  ];
  const count = selected.length;
  const stats = {
    total: count,
    left: sideTarget,
    right: sideTarget,
    far: farTarget
  };
  const mesh = new THREE.InstancedMesh(geometry, flowerMaterials, count);
  mesh.name = 'NeonSunflowerField';
  const dummy = new THREE.Object3D();
  const quat = new THREE.Quaternion();
  const tiltQ = new THREE.Quaternion();
  const yawQ = new THREE.Quaternion();
  for (let i = 0; i < count; i += 1) {
    const item = selected[i];
    dummy.position.copy(item.pos);
    yawQ.setFromAxisAngle(UP, item.yaw);
    tiltQ.setFromAxisAngle(new THREE.Vector3(1, 0, 0), item.tilt);
    quat.copy(yawQ).multiply(tiltQ);
    dummy.quaternion.copy(quat);
    dummy.scale.setScalar(item.scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  group.add(mesh);

  // 花田里的近地辉光。用 Points 代替成千上万的小灯。
  const glints = [];
  const glintColors = [];
  const color = new THREE.Color();
  for (let i = 0; i < 440; i += 1) {
    const ss = rngRange(rng, 0, 500);
    if (rng() < 0.18) continue;
    const side = rng() > 0.45 ? 1 : -1;
    if (side === -1 && ss > 174 && ss < 335) continue;
    const lat = side * rngRange(rng, 6.2, 25);
    const frame = track.sampleAt(ss);
    const pos = new THREE.Vector3().copy(frame.position).addScaledVector(frame.right, lat);
    glints.push(pos.x, frame.position.y + rngRange(rng, 0.25, 2.5), pos.z);
    color.set(rng() > 0.7 ? 0x2af3ff : 0xffaf37);
    glintColors.push(color.r, color.g, color.b);
  }
  const gGeo = new THREE.BufferGeometry();
  gGeo.setAttribute('position', new THREE.Float32BufferAttribute(glints, 3));
  gGeo.setAttribute('color', new THREE.Float32BufferAttribute(glintColors, 3));
  const gMat = new THREE.PointsMaterial({
    size: 0.075,
    map: glowTexture(64),
    transparent: true,
    opacity: 0.9,
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
    toneMapped: false
  });
  const gPoints = new THREE.Points(gGeo, gMat);
  group.add(gPoints);
  return { mesh, stats };
}

function buildFireflies(group, track, quality) {
  const rng = mulberry32(4422);
  const count = quality === 'low' ? 140 : 280;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const sizes = new Float32Array(count);
  const color = new THREE.Color();
  for (let i = 0; i < count; i += 1) {
    const s = rngRange(rng, 0, 520);
    const side = rng() > 0.42 ? 1 : -1;
    if (side === -1 && s > 170 && s < 335) {
      // 湿地水面上也有光子，但稍低
      const f = track.sampleAt(s);
      const p = new THREE.Vector3().copy(f.position).addScaledVector(f.right, -rngRange(rng, 12, 30));
      positions[i * 3] = p.x;
      positions[i * 3 + 1] = f.position.y + rngRange(rng, 0.4, 4.5);
      positions[i * 3 + 2] = p.z;
    } else {
      const f = track.sampleAt(s);
      const p = new THREE.Vector3().copy(f.position).addScaledVector(f.right, side * rngRange(rng, 6, 23));
      positions[i * 3] = p.x;
      positions[i * 3 + 1] = f.position.y + rngRange(rng, 0.5, 4.0);
      positions[i * 3 + 2] = p.z;
    }
    color.set(rng() > 0.68 ? 0x37f5ff : 0xffb02e);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
    phases[i] = rng() * TAU;
    sizes[i] = rngRange(rng, 0.05, 0.17);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
    vertexShader: /* glsl */ `
      attribute float aPhase;
      attribute float aSize;
      uniform float uTime;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vColor = color;
        vec3 p = position;
        p.y += sin(uTime * 0.85 + aPhase) * 0.38;
        p.x += sin(uTime * 0.32 + aPhase * 1.7) * 0.42;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (aSize * 620.0 / max(1.0, -mv.z)) * uPixelRatio;
        gl_PointSize = clamp(gl_PointSize, 0.7, 22.0);
        vAlpha = 0.5 + 0.5 * sin(uTime * 1.5 + aPhase * 2.3);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float alpha = 1.0 - smoothstep(0.05, 0.5, d) * (0.45 + vAlpha * 0.55);
        gl_FragColor = vec4(vColor * 1.2, alpha);
      }
    `
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.userData.update = (time) => {
    mat.uniforms.uTime.value = time;
  };
  group.add(points);
  points.userData.isFirefly = true;
  group.userData.firefly = points;
  // 环境 update 中统一更新。
  const tick = (time) => { mat.uniforms.uTime.value = time; };
  points.userData.tick = tick;
  group.userData.fireflyTick = tick;
  return points;
}

function buildCity(group, track, quality, rng) {
  const buildingCount = quality === 'low' ? 52 : 82;
  const tallCount = quality === 'low' ? 36 : 58;
  const buildings = [];
  const baseGeo = new THREE.BoxGeometry(1, 1, 1);
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.58, metalness: 0.46, envMapIntensity: 0.42
  });
  const baseMesh = new THREE.InstancedMesh(baseGeo, baseMat, buildingCount);
  const color = new THREE.Color();
  const dummy = new THREE.Object3D();

  for (let i = 0; i < buildingCount; i += 1) {
    const s = rngRange(rng, 8, Math.min(track.length - 20, 1130));
    const side = rng() > 0.47 ? 1 : -1;
    const nearRoad = rng() < 0.42;
    const lateral = side * (nearRoad ? rngRange(rng, 44, 78) : rngRange(rng, 72, 168));
    const f = track.sampleAt(s);
    const pos = new THREE.Vector3().copy(f.position).addScaledVector(f.right, lateral);
    const h = rngRange(rng, nearRoad ? 24 : 32, nearRoad ? 72 : 124);
    const w = rngRange(rng, 7, 17);
    const d = rngRange(rng, 7, 18);
    const rotation = f.yaw + rngRange(rng, -0.22, 0.22);
    buildings.push({ pos, h, w, d, rotation, s, side, nearRoad, lateral });
    dummy.position.set(pos.x, -1.4 + h / 2, pos.z);
    dummy.rotation.set(0, rotation, 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    baseMesh.setMatrixAt(i, dummy.matrix);
    color.setHex(i % 7 === 0 ? 0x121a2d : i % 5 === 0 ? 0x171323 : 0x0a1018);
    baseMesh.setColorAt(i, color);
  }
  baseMesh.instanceMatrix.needsUpdate = true;
  if (baseMesh.instanceColor) baseMesh.instanceColor.needsUpdate = true;
  baseMesh.frustumCulled = false;
  group.add(baseMesh);

  // 远景天际线：放在太阳两侧，留出落日通道。
  const farMesh = new THREE.InstancedMesh(baseGeo, baseMat, tallCount);
  for (let i = 0; i < tallCount; i += 1) {
    const side = rng() > 0.5 ? 1 : -1;
    const x = side * rngRange(rng, 125, 760);
    const z = rngRange(rng, 1120, 1750);
    const h = rngRange(rng, 34, 152);
    dummy.position.set(x, -1.2 + h / 2, z);
    dummy.rotation.set(0, rngRange(rng, -0.15, 0.15), 0);
    dummy.scale.set(rngRange(rng, 10, 30), h, rngRange(rng, 10, 28));
    dummy.updateMatrix();
    farMesh.setMatrixAt(i, dummy.matrix);
    color.setHex(i % 6 === 0 ? 0x151229 : 0x080c16);
    farMesh.setColorAt(i, color);
  }
  farMesh.instanceMatrix.needsUpdate = true;
  if (farMesh.instanceColor) farMesh.instanceColor.needsUpdate = true;
  farMesh.frustumCulled = false;
  group.add(farMesh);

  // 窗格：每个窗是独立四边形，批成 InstancedMesh。
  const windowMatrices = [];
  const windowColors = [];
  const winColor = new THREE.Color();
  buildings.forEach((b) => {
    const facadeNormal = new THREE.Vector3().subVectors(track.sampleAt(b.s).position, b.pos);
    facadeNormal.y = 0;
    facadeNormal.normalize();
    const facadeYaw = Math.atan2(facadeNormal.x, facadeNormal.z);
    const right = new THREE.Vector3(facadeNormal.z, 0, -facadeNormal.x);
    const cols = Math.max(2, Math.floor(b.w / 1.55));
    const rows = Math.min(18, Math.floor(b.h / 2.7));
    const offset = Math.max(b.w, b.d) * 0.515;
    for (let rr = 0; rr < rows; rr += 1) {
      for (let cc = 0; cc < cols; cc += 1) {
        if (rng() > 0.36) continue;
        const lx = (cc - (cols - 1) / 2) * (b.w / (cols + 0.6));
        const ly = 2 + rr * 2.55 + rngRange(rng, -0.18, 0.18);
        const pos = new THREE.Vector3(
          b.pos.x + right.x * lx + facadeNormal.x * offset,
          -1.4 + ly,
          b.pos.z + right.z * lx + facadeNormal.z * offset
        );
        const quat = new THREE.Quaternion().setFromAxisAngle(UP, facadeYaw);
        const scale = new THREE.Vector3(0.62 + rng() * 0.55, 0.7 + rng() * 0.65, 1);
        windowMatrices.push({ pos, quat, scale });
        winColor.setHex(pick(rng, WINDOW_COLORS));
        winColor.multiplyScalar(rngRange(rng, 0.45, 1));
        windowColors.push(winColor.r, winColor.g, winColor.b);
      }
    }
  });

  const windowGeo = new THREE.PlaneGeometry(1, 1);
  const windowMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.9,
    vertexColors: false,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false
  });
  const windowMesh = new THREE.InstancedMesh(windowGeo, windowMaterial, windowMatrices.length);
  windowMatrices.forEach((item, i) => {
    dummy.position.copy(item.pos);
    dummy.quaternion.copy(item.quat);
    dummy.scale.copy(item.scale);
    dummy.updateMatrix();
    windowMesh.setMatrixAt(i, dummy.matrix);
    windowMesh.setColorAt(i, new THREE.Color(windowColors[i * 3], windowColors[i * 3 + 1], windowColors[i * 3 + 2]));
  });
  windowMesh.instanceMatrix.needsUpdate = true;
  if (windowMesh.instanceColor) windowMesh.instanceColor.needsUpdate = true;
  windowMesh.frustumCulled = false;
  group.add(windowMesh);

  // 霓虹楼体边缘。
  const edgeMatrices = [];
  buildings.forEach((b) => {
    if (rng() > 0.48) return;
    const f = track.sampleAt(b.s);
    const edgeSide = b.side;
    const p = b.pos.clone().addScaledVector(f.right, edgeSide * b.w * 0.51);
    const quat = new THREE.Quaternion().setFromAxisAngle(UP, b.rotation);
    edgeMatrices.push({
      pos: new THREE.Vector3(p.x, -1.4 + b.h * 0.5, p.z),
      quat,
      scale: new THREE.Vector3(0.12, b.h, 0.12),
      color: rng() > 0.5 ? PALETTE.cyan : PALETTE.magenta
    });
  });
  const edgeGeo = new THREE.BoxGeometry(1, 1, 1);
  const edgeMesh = new THREE.InstancedMesh(edgeGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), edgeMatrices.length);
  edgeMatrices.forEach((item, i) => {
    dummy.position.copy(item.pos);
    dummy.quaternion.copy(item.quat);
    dummy.scale.copy(item.scale);
    dummy.updateMatrix();
    edgeMesh.setMatrixAt(i, dummy.matrix);
    edgeMesh.setColorAt(i, new THREE.Color(item.color));
  });
  edgeMesh.instanceMatrix.needsUpdate = true;
  if (edgeMesh.instanceColor) edgeMesh.instanceColor.needsUpdate = true;
  edgeMesh.frustumCulled = false;
  group.add(edgeMesh);

  // 自绘中文霓虹招牌，共 10 块。每块都可读、可辨。
  const signTextures = NEON_SIGNS.map((text, i) => ({
    texture: makeLabelTexture(text, {
      width: 512, height: 512,
      color: i % 2 ? '#ffd978' : '#9bfbff',
      glow: i % 2 ? '#ff872f' : '#20d7ff',
      background: 'rgba(5,8,18,.72)',
      border: i % 2 ? 'rgba(255,168,65,.82)' : 'rgba(67,244,255,.78)',
      font: '700 118px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif'
    }),
    vertical: i % 3 === 0
  }));
  buildings.slice(0, 10).forEach((b, i) => {
    const f = track.sampleAt(b.s);
    const normal = new THREE.Vector3().subVectors(f.position, b.pos);
    normal.y = 0;
    normal.normalize();
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(6.2, 6.2),
      new THREE.MeshBasicMaterial({
        map: signTextures[i % signTextures.length].texture,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false
      })
    );
    sign.position.set(
      b.pos.x + normal.x * (Math.max(b.w, b.d) * 0.53),
      -1.4 + rngRange(rng, b.h * 0.42, b.h * 0.76),
      b.pos.z + normal.z * (Math.max(b.w, b.d) * 0.53)
    );
    sign.rotation.y = Math.atan2(normal.x, normal.z);
    group.add(sign);
  });

  // 建筑屋顶点光。
  const beacons = [];
  buildings.slice(0, 30).forEach((b) => {
    beacons.push(b.pos.x, -1.4 + b.h + 1.2, b.pos.z);
  });
  const beaconGeo = new THREE.BufferGeometry();
  beaconGeo.setAttribute('position', new THREE.Float32BufferAttribute(beacons, 3));
  const beaconMat = new THREE.PointsMaterial({
    size: 2.1,
    map: glowTexture(64),
    transparent: true,
    opacity: 0.6,
    color: PALETTE.magenta,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false
  });
  group.add(new THREE.Points(beaconGeo, beaconMat));

  return { baseMesh, farMesh, windowMesh, edgeMesh, buildings };
}

function buildAirTraffic(group, rng) {
  const count = 12;
  const geo = new THREE.BoxGeometry(0.32, 0.2, 1.4);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const cars = [];
  for (let i = 0; i < count; i += 1) {
    cars.push({
      phase: rng() * TAU,
      radiusX: rngRange(rng, 180, 420),
      radiusZ: rngRange(rng, 80, 160),
      z: rngRange(rng, 80, 430),
      y: rngRange(rng, 34, 82),
      speed: rngRange(rng, 0.05, 0.14),
      color: i % 3 === 0 ? PALETTE.cyan : i % 3 === 1 ? PALETTE.amber : PALETTE.magenta,
      scale: rngRange(rng, 1, 2.1)
    });
    color.setHex(cars[i].color);
    mesh.setColorAt(i, color);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false;
  group.add(mesh);
  return {
    mesh,
    update(time) {
      for (let i = 0; i < count; i += 1) {
        const car = cars[i];
        const a = car.phase + time * car.speed;
        const x = Math.cos(a) * car.radiusX;
        const z = 220 + Math.sin(a) * car.radiusZ + car.z * 0.1;
        const y = car.y + Math.sin(a * 2 + car.phase) * 2;
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, -a + Math.PI / 2, Math.sin(a * 1.2) * 0.14);
        dummy.scale.setScalar(car.scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  };
}

function buildTurbines(group, track) {
  const list = [];
  const positions = [
    [-58, 640, 38],
    [-88, 795, 28],
    [82, 700, 30]
  ];
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x1b222a, roughness: 0.45, metalness: 0.7 });
  const trimMat = new THREE.MeshBasicMaterial({ color: 0x28efff, toneMapped: false });
  positions.forEach(([x, z, h], index) => {
    const root = new THREE.Group();
    root.position.set(x, 0, z);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.75, h, 8), baseMat);
    mast.position.y = h / 2;
    root.add(mast);
    const rotor = new THREE.Group();
    rotor.position.y = h;
    for (let i = 0; i < 3; i += 1) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.18, h * 0.65, 0.15), baseMat);
      blade.position.y = h * 0.3;
      blade.rotation.z = (i / 3) * TAU;
      rotor.add(blade);
    }
    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 6), trimMat);
    rotor.add(hub);
    root.add(rotor);
    group.add(root);
    list.push({ root, rotor, speed: 0.26 + index * 0.04 });
  });
  return list;
}

function buildProps(group, track, rng) {
  const props = [];
  // 起点 / 终点门架，同时用作者自己绘制的标题作为第一帧的识别物。
  props.push(buildArch(group, track, track.startDistance + 30, '霓虹追风', '新奥蕾莉亚 // 夜行投递 07', 0x27e9ff));
  props.push(buildArch(group, track, track.finishDistance + 1, '落日终端', '投递完成 · 数据归航', 0xffb13c, true));

  // 三个检查点的全息环。
  CONFIG.checkpoints.forEach((cp, index) => {
    const f = track.sampleAt(cp.distance);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(5.4, 0.055, 6, 96),
      new THREE.MeshBasicMaterial({
        color: index === 1 ? 0x43e5ff : 0xffc14d,
        transparent: true,
        opacity: 0.86,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide
      })
    );
    ring.position.copy(f.position);
    ring.position.y += 2.2;
    ring.rotation.y = f.yaw;
    group.add(ring);
    const ring2 = ring.clone();
    ring2.scale.setScalar(1.08);
    ring2.material = ring.material.clone();
    ring2.material.opacity = 0.2;
    group.add(ring2);
    props.push({ type: 'checkpointRing', ring, ring2, baseY: ring.position.y, phase: index * 1.4 });
  });

  // 路侧全息路牌。
  const signTexts = ['花海', '湿地', '落日'];
  for (let i = 0; i < 3; i += 1) {
    const s = 175 + i * 300;
    const f = track.sampleAt(s);
    const side = i % 2 === 0 ? 1 : -1;
    const pos = new THREE.Vector3().copy(f.position).addScaledVector(f.right, side * 7.2);
    const tex = makeLabelTexture(signTexts[i], {
      width: 512, height: 256,
      color: i === 2 ? '#ffd76c' : '#9afaff',
      glow: i === 2 ? '#ff6f27' : '#1fd4ff',
      background: 'rgba(4,9,20,.55)',
      border: i === 2 ? 'rgba(255,178,64,.7)' : 'rgba(72,238,255,.65)',
      font: '700 132px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif'
    });
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(3.8, 1.9),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
    );
    mesh.position.copy(pos);
    mesh.position.y += 3.4;
    mesh.rotation.y = f.yaw;
    group.add(mesh);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.08, 2.6, 6), new THREE.MeshStandardMaterial({ color: 0x242c37, metalness: 0.8, roughness: 0.3 }));
    pole.position.set(pos.x, f.position.y + 1.3, pos.z);
    group.add(pole);
    props.push({ type: 'sign', mesh, baseY: mesh.position.y, phase: i });
  }

  return {
    update(time) {
      props.forEach((prop) => {
        if (prop.type === 'checkpointRing') {
          prop.ring.rotation.z = Math.sin(time * 0.2 + prop.phase) * 0.18;
          prop.ring2.rotation.z = -time * 0.08;
          prop.ring.position.y = prop.baseY + Math.sin(time * 1.2 + prop.phase) * 0.08;
        } else if (prop.type === 'sign') {
          prop.mesh.position.y = prop.baseY + Math.sin(time * 0.75 + prop.phase) * 0.06;
        }
      });
    },
    props
  };
}

function buildArch(group, track, distance, title, subtitle, color, finish = false) {
  const f = track.sampleAt(distance);
  const root = new THREE.Group();
  root.position.copy(f.position);
  root.rotation.y = f.yaw;
  const metal = new THREE.MeshStandardMaterial({ color: 0x1a2330, metalness: 0.82, roughness: 0.3 });
  const neon = new THREE.MeshBasicMaterial({ color, toneMapped: false });
  const postGeo = new THREE.BoxGeometry(0.42, 7.5, 0.42);
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(postGeo, metal);
    post.position.set(side * 5.6, 3.75, 0);
    root.add(post);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 6.9, 0.07), neon);
    strip.position.set(side * 5.36, 3.8, 0);
    root.add(strip);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.42, 0.45), metal);
  beam.position.set(0, 7.2, 0);
  root.add(beam);
  const beamNeon = new THREE.Mesh(new THREE.BoxGeometry(11.2, 0.065, 0.085), neon);
  beamNeon.position.set(0, 6.92, 0.28);
  root.add(beamNeon);

  const tex = makeLabelTexture(title, {
    width: 1024, height: 256,
    color: finish ? '#ffdf8d' : '#a4feff',
    glow: finish ? '#ff8628' : '#21d6ff',
    background: 'rgba(4,8,18,.78)',
    border: finish ? 'rgba(255,178,64,.8)' : 'rgba(62,238,255,.8)',
    font: '900 120px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif'
  });
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(8.2, 2.05),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })
  );
  sign.position.set(0, 5.65, 0.16);
  sign.rotation.y = Math.PI;
  root.add(sign);
  const subtitleMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(5.4, 0.68),
    new THREE.MeshBasicMaterial({
      map: makeLabelTexture(subtitle, {
        width: 1024, height: 128,
        color: '#86e9ee',
        glow: '#1ad8ee',
        background: 'rgba(4,8,18,.62)',
        border: 'rgba(55,200,220,.36)',
        font: '600 44px "PingFang SC", "Hiragino Sans GB", sans-serif'
      }),
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false
    })
  );
  subtitleMesh.position.set(0, 4.35, 0.15);
  subtitleMesh.rotation.y = Math.PI;
  root.add(subtitleMesh);
  if (finish) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(4.6, 0.1, 8, 96),
      new THREE.MeshBasicMaterial({ color: 0xffc75a, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide })
    );
    ring.position.y = 2.8;
    root.add(ring);
  }
  group.add(root);
  return { type: 'arch', root };
}

function buildCitadel(group, track, quality, rng) {
  const finish = track.sampleAt(track.finishDistance);
  const center = new THREE.Vector3().copy(finish.position)
    .addScaledVector(finish.tangent, 120)
    .addScaledVector(finish.right, -88);
  const root = new THREE.Group();
  root.position.copy(center);
  root.rotation.y = finish.yaw;
  group.add(root);

  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x121421, roughness: 0.82, metalness: 0.3, flatShading: true, envMapIntensity: 0.3
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x131b2a, roughness: 0.44, metalness: 0.72, envMapIntensity: 0.6
  });
  const cyan = new THREE.MeshBasicMaterial({ color: 0x28f0ff, toneMapped: false });
  const amber = new THREE.MeshBasicMaterial({ color: 0xffbb43, toneMapped: false });
  const pink = new THREE.MeshBasicMaterial({ color: 0xff409f, toneMapped: false });

  const island = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), rockMat);
  island.scale.set(44, 19, 34);
  island.position.y = 25;
  root.add(island);
  const keel = new THREE.Mesh(new THREE.ConeGeometry(18, 33, 7), rockMat);
  keel.position.y = 7;
  keel.rotation.z = 0.12;
  root.add(keel);

  const platform = new THREE.Mesh(new THREE.CylinderGeometry(28, 30, 4.2, 48), metalMat);
  platform.position.y = 50;
  root.add(platform);
  const platformRing = new THREE.Mesh(new THREE.TorusGeometry(28.4, 0.25, 6, 96), cyan);
  platformRing.position.y = 52.2;
  platformRing.rotation.x = Math.PI / 2;
  root.add(platformRing);

  const keep = new THREE.Mesh(new THREE.BoxGeometry(24, 35, 24), metalMat);
  keep.position.y = 69;
  root.add(keep);
  const keep2 = new THREE.Mesh(new THREE.BoxGeometry(14, 25, 14), metalMat);
  keep2.position.y = 96;
  root.add(keep2);
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 7.4, 30, 16), metalMat);
  tower.position.y = 123;
  root.add(tower);
  const spire = new THREE.Mesh(new THREE.ConeGeometry(5.2, 48, 10), metalMat);
  spire.position.y = 160;
  root.add(spire);

  for (const [y, radius, material] of [[73, 16, cyan], [89, 24, amber], [116, 26, pink], [166, 11, cyan]]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.16, 5, 80), material);
    ring.position.y = y;
    ring.rotation.x = Math.PI / 2;
    root.add(ring);
  }

  // 四个角楼 + 发光顶部。
  for (let i = 0; i < 4; i += 1) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    const x = Math.cos(a) * 19;
    const z = Math.sin(a) * 19;
    const t = new THREE.Mesh(new THREE.BoxGeometry(6, 24, 6), metalMat);
    t.position.set(x, 64, z);
    root.add(t);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(3.2, 9, 4), metalMat);
    cap.position.set(x, 80.5, z);
    root.add(cap);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6), i % 2 ? amber : pink);
    beacon.position.set(x, 85.5, z);
    root.add(beacon);
  }

  // 空中浮动碎片。
  for (let i = 0; i < (quality === 'low' ? 5 : 10); i += 1) {
    const a = rng() * TAU;
    const radius = rngRange(rng, 40, 67);
    const shard = new THREE.Mesh(new THREE.IcosahedronGeometry(rngRange(rng, 1.3, 4.2), 1), rockMat);
    shard.position.set(Math.cos(a) * radius, rngRange(rng, 18, 82), Math.sin(a) * radius * 0.7);
    shard.scale.y = rngRange(rng, 0.7, 1.7);
    root.add(shard);
  }

  // 新奥蕾莉亚的中文招牌。
  const signTex = makeLabelTexture('新奥蕾莉亚', {
    width: 1024, height: 220,
    color: '#a6feff',
    glow: '#24ddff',
    background: 'rgba(4,9,20,.7)',
    border: 'rgba(61,238,255,.7)',
    font: '800 126px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif'
  });
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 5.2),
    new THREE.MeshBasicMaterial({ map: signTex, transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })
  );
  sign.position.set(0, 78, 31);
  sign.rotation.y = Math.PI;
  root.add(sign);
  const title2 = new THREE.Mesh(
    new THREE.PlaneGeometry(15, 2.2),
    new THREE.MeshBasicMaterial({
      map: makeLabelTexture('落日·数据龙巢', {
        width: 1024, height: 160, color: '#ffd77d', glow: '#ff6e2d',
        background: 'rgba(10,5,15,.6)', border: 'rgba(255,166,60,.48)',
        font: '600 84px "PingFang SC", "Hiragino Sans GB", sans-serif'
      }),
      transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false
    })
  );
  title2.position.set(0, 71.5, 32);
  title2.rotation.y = Math.PI;
  root.add(title2);

  // 数据瀑布。用统一 shader 绘制流动光带，保证“倒影里的数据瀑布”也是真几何。
  const waterfallMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColorA: { value: new THREE.Color(0x38f8ff) }, uColorB: { value: new THREE.Color(0x0d82ff) } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      varying vec2 vUv;
      void main() {
        float flow = fract(vUv.y * 7.0 - uTime * 0.38 + sin(vUv.x * 18.0 + uTime) * 0.04);
        float streak = smoothstep(0.02, 0.11, flow) * 1.0 - smoothstep(0.12, 0.46, flow);
        float edge = smoothstep(0.0, 0.15, vUv.x) * 1.0 - smoothstep(0.85, 1.0, vUv.x);
        float alpha = streak * edge * 0.48 + edge * 0.08;
        vec3 color = mix(uColorB, uColorA, flow);
        gl_FragColor = vec4(color * 1.35, alpha);
      }
    `
  });
  const falls = [];
  for (let i = 0; i < 4; i += 1) {
    const x = -18 + i * 12;
    const fall = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 58), waterfallMat);
    fall.position.set(x, 28, 18 + (i % 2) * 2);
    fall.rotation.y = Math.PI;
    root.add(fall);
    falls.push(fall);
  }
  const mist = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture(128), color: 0x38eaff, transparent: true, opacity: 0.22,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
  }));
  mist.scale.set(50, 9, 1);
  mist.position.y = 1.2;
  root.add(mist);

  // 远景点光。
  const beaconGeo = new THREE.BufferGeometry();
  const beaconPos = [];
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * TAU;
    beaconPos.push(Math.cos(a) * 29, 51 + (i % 4) * 10, Math.sin(a) * 29);
  }
  beaconGeo.setAttribute('position', new THREE.Float32BufferAttribute(beaconPos, 3));
  root.add(new THREE.Points(beaconGeo, new THREE.PointsMaterial({
    size: 1.8, map: glowTexture(64), color: 0x43f4ff, transparent: true,
    opacity: 0.68, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
  })));

  return {
    root,
    update(time) {
      waterfallMat.uniforms.uTime.value = time;
      root.position.y = Math.sin(time * 0.18) * 0.5;
    }
  };
}

function buildPickups(group, track) {
  const count = CONFIG.coreCount;
  const start = track.startDistance + 110;
  const end = track.finishDistance - 82;
  const lat = [-1.8, 1.15, -0.5, 1.65, 0, -1.5, 1.5, -0.7, 0.8];
  const objects = [];
  const ringGeo = new THREE.TorusGeometry(0.7, 0.045, 8, 40);
  const coreGeo = new THREE.DodecahedronGeometry(0.27, 0);
  const beamGeo = new THREE.CylinderGeometry(0.025, 0.025, 12, 5, 1, true);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xffd35e, transparent: true, opacity: 0.94,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
  });
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xffe8a1, toneMapped: false });
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffb740, transparent: true, opacity: 0.14,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide
  });
  const glowMat = new THREE.SpriteMaterial({
    map: glowTexture(128), color: 0xffd76b, transparent: true, opacity: 0.76,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
  });
  for (let i = 0; i < count; i += 1) {
    const distance = start + ((end - start) * i) / (count - 1);
    const frame = track.sampleAt(distance);
    const pos = new THREE.Vector3().copy(frame.position).addScaledVector(frame.right, lat[i]);
    const root = new THREE.Group();
    root.position.copy(pos);
    root.position.y += 1.3;
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.y = frame.yaw;
    root.add(ring);
    const core = new THREE.Mesh(coreGeo, coreMat);
    core.scale.setScalar(1);
    root.add(core);
    const sprite = new THREE.Sprite(glowMat.clone());
    sprite.scale.set(2.2, 2.2, 1);
    root.add(sprite);
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.y = 6;
    root.add(beam);
    root.visible = true;
    group.add(root);
    objects.push({
      root, ring, core, sprite, beam,
      distance, lateral: lat[i],
      baseY: root.position.y,
      collected: false,
      phase: i * 0.84
    });
  }

  return {
    objects,
    update(time) {
      objects.forEach((item) => {
        if (item.collected) return;
        item.root.position.y = item.baseY + Math.sin(time * 2.1 + item.phase) * 0.16;
        item.ring.rotation.z = time * 1.8 + item.phase;
        item.core.rotation.y = time * 1.2 + item.phase;
        item.core.rotation.x = time * 0.7;
        item.sprite.material.opacity = 0.58 + 0.2 * Math.sin(time * 2.5 + item.phase);
      });
    },
    reset() {
      objects.forEach((item) => {
        item.collected = false;
        item.root.visible = true;
        item.beam.visible = true;
        item.root.position.y = item.baseY;
      });
    },
    collect(item) {
      if (item.collected) return false;
      item.collected = true;
      item.root.visible = false;
      return true;
    }
  };
}
