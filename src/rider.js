import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { canvasTexture, clamp, damp, makeLabelTexture } from './utils.js';
import { mergeStaticMeshes } from './merge.js';

const UP = new THREE.Vector3(0, 1, 0);

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.42,
    metalness: opts.metalness ?? 0.28,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 1,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    side: opts.side ?? THREE.FrontSide,
    envMapIntensity: opts.envMapIntensity ?? 0.85
  });
}

function rounded(w, h, d, r = 0.05) {
  return new RoundedBoxGeometry(w, h, d, 3, Math.min(r, Math.min(w, h, d) * 0.45));
}

function addMesh(parent, geometry, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function tubeBetween(parent, a, b, radius, material, segments = 8) {
  const direction = new THREE.Vector3().subVectors(b, a);
  const length = direction.length();
  const geo = new THREE.CylinderGeometry(radius, radius, length, segments, 1);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(UP, direction.normalize());
  parent.add(mesh);
  return mesh;
}

function makeFenderGeometry(centerZ, radius, width, thickness, start, end) {
  const segments = 22;
  const positions = [];
  const indices = [];
  for (let i = 0; i <= segments; i += 1) {
    const a = start + ((end - start) * i) / segments;
    const y = 0.33 + Math.cos(a) * radius;
    const z = centerZ + Math.sin(a) * radius;
    for (const inner of [0, 1]) {
      for (const sx of [-1, 1]) {
        positions.push(sx * width / 2, y - inner * thickness, z - inner * thickness * 0.22);
      }
    }
  }
  for (let i = 0; i < segments; i += 1) {
    const a = i * 4;
    const b = (i + 1) * 4;
    indices.push(a + 2, a + 3, b + 3, a + 2, b + 3, b + 2);
    indices.push(a, a + 1, b + 1, a, b + 1, b);
    indices.push(a, a + 2, b + 2, a, b + 2, b);
    indices.push(a + 1, a + 3, b + 3, a + 1, b + 3, b + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function makeBoxDecal() {
  return canvasTexture(512, 512, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(18,6,12,.9)');
    grad.addColorStop(1, 'rgba(8,4,9,.96)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,183,57,.8)';
    ctx.lineWidth = 8;
    ctx.strokeRect(14, 14, w - 28, h - 28);
    // 太阳标记（作者自绘）
    ctx.save();
    ctx.translate(92, 104);
    ctx.strokeStyle = '#ffd267';
    ctx.lineWidth = 8;
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 30, Math.sin(a) * 30);
      ctx.lineTo(Math.cos(a) * 48, Math.sin(a) * 48);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffc23f';
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd571';
    ctx.font = '900 68px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
    ctx.shadowColor = '#ff7a26';
    ctx.shadowBlur = 20;
    ctx.fillText('霓虹速运', w / 2, 116);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#f8f6ff';
    ctx.font = '900 104px "Arial Narrow", "Helvetica Neue", sans-serif';
    ctx.fillText('07', w / 2 + 4, 265);
    ctx.strokeStyle = 'rgba(61,238,255,.9)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(70, 310);
    ctx.lineTo(w - 70, 310);
    ctx.stroke();
    ctx.fillStyle = '#7ff9ff';
    ctx.font = '600 32px "PingFang SC", "Hiragino Sans GB", sans-serif';
    ctx.fillText('落日线 · 夜班骑手', w / 2, 364);
    ctx.fillStyle = 'rgba(255,255,255,.6)';
    ctx.font = '500 24px "Menlo", monospace';
    ctx.fillText('新奥蕾莉亚 // 23:47', w / 2, 426);
  });
}

function makeArmature() {
  const root = new THREE.Group();
  root.name = 'Rider';
  const lean = new THREE.Group();
  root.add(lean);

  const M = {
    body: mat(0x0a9a9c, { roughness: 0.3, metalness: 0.54, emissive: 0x064447, emissiveIntensity: 0.62 }),
    bodyDark: mat(0x070b11, { roughness: 0.3, metalness: 0.72 }),
    frame: mat(0x111823, { roughness: 0.38, metalness: 0.66 }),
    orange: mat(0xff6a28, { roughness: 0.38, metalness: 0.28, emissive: 0x7a1f06, emissiveIntensity: 0.82 }),
    chrome: mat(0xa7bac2, { roughness: 0.16, metalness: 1 }),
    tire: mat(0x07080c, { roughness: 0.82, metalness: 0.05 }),
    rubber: mat(0x171a20, { roughness: 0.9, metalness: 0.05 }),
    seat: mat(0x14151b, { roughness: 0.55, metalness: 0.18 }),
    cyan: new THREE.MeshBasicMaterial({ color: 0x42f5ff, toneMapped: false }),
    amber: new THREE.MeshBasicMaterial({ color: 0xffb342, toneMapped: false }),
    red: new THREE.MeshBasicMaterial({ color: 0xff2a46, toneMapped: false }),
    headlight: new THREE.MeshBasicMaterial({ color: 0xd6feff, toneMapped: false }),
    visor: new THREE.MeshPhysicalMaterial({
      color: 0x07131d, roughness: 0.06, metalness: 0.8,
      transparent: true, opacity: 0.96, envMapIntensity: 1.4, clearcoat: 1
    }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x1a3747, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.28,
      side: THREE.DoubleSide, envMapIntensity: 1.2
    }),
    jacket: mat(0x8a1829, { roughness: 0.5, metalness: 0.1, emissive: 0x3a0710, emissiveIntensity: 0.7 }),
    jacketPlate: mat(0x1b0c13, { roughness: 0.34, metalness: 0.42, emissive: 0x35060e, emissiveIntensity: 0.78 }),
    pants: mat(0x1b2030, { roughness: 0.58, metalness: 0.1 }),
    glove: mat(0x080b12, { roughness: 0.52, metalness: 0.2 }),
    helmet: mat(0x1b2230, { roughness: 0.2, metalness: 0.6, emissive: 0x071525, emissiveIntensity: 0.72 }),
    scarf: null
  };

  // ---------------- wheels ----------------
  const wheelGeo = new THREE.TorusGeometry(0.238, 0.07, 9, 34);
  const rimGeo = new THREE.TorusGeometry(0.165, 0.014, 6, 30);
  const rimOuterGeo = new THREE.TorusGeometry(0.205, 0.009, 5, 30);
  const hubGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.16, 18);
  const discGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.012, 20);
  const spokeGeo = new THREE.BoxGeometry(0.026, 0.31, 0.018);

  const wheels = [];
  const makeWheel = (z, isFront) => {
    const wheel = new THREE.Group();
    wheel.position.set(0, 0.33, z);
    const tire = new THREE.Mesh(wheelGeo, M.tire);
    tire.rotation.y = Math.PI / 2;
    wheel.add(tire);
    const rim = new THREE.Mesh(rimGeo, M.cyan);
    rim.rotation.y = Math.PI / 2;
    wheel.add(rim);
    const outer = new THREE.Mesh(rimOuterGeo, M.chrome);
    outer.rotation.y = Math.PI / 2;
    wheel.add(outer);
    const hub = new THREE.Mesh(hubGeo, M.chrome);
    hub.rotation.z = Math.PI / 2;
    wheel.add(hub);
    const disc = new THREE.Mesh(discGeo, M.frame);
    disc.rotation.z = Math.PI / 2;
    disc.position.x = 0.035;
    wheel.add(disc);
    for (let k = 0; k < 3; k += 1) {
      const spoke = new THREE.Mesh(spokeGeo, M.frame);
      spoke.rotation.x = (k * Math.PI) / 3;
      wheel.add(spoke);
    }
    for (const side of [-1, 1]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.083, 0.01, 5, 20), M.orange);
      ring.rotation.y = Math.PI / 2;
      ring.position.x = side * 0.083;
      wheel.add(ring);
    }
    const valve = new THREE.Mesh(new THREE.SphereGeometry(0.018, 6, 4), M.orange);
    valve.position.set(0.085, 0.15, 0);
    wheel.add(valve);
    wheels.push({ wheel, isFront });
    return wheel;
  };

  const frontSteer = new THREE.Group();
  frontSteer.position.set(0, 0, 0.7);
  const frontWheel = makeWheel(0, true);
  frontWheel.position.set(0, 0.33, 0);
  frontSteer.add(frontWheel);
  const frontFender = new THREE.Mesh(makeFenderGeometry(0, 0.365, 0.16, 0.026, -1.17, 1.05), M.body);
  frontFender.position.set(0, 0, 0);
  frontSteer.add(frontFender);
  const frontFenderTrim = new THREE.Mesh(makeFenderGeometry(0, 0.38, 0.04, 0.01, -0.8, 0.96), M.orange);
  frontFenderTrim.position.set(0, 0, 0);
  frontSteer.add(frontFenderTrim);
  // 前叉
  for (const side of [-1, 1]) {
    tubeBetween(frontSteer, new THREE.Vector3(side * 0.085, 0.33, 0), new THREE.Vector3(side * 0.07, 0.86, -0.17), 0.02, M.chrome, 8);
    tubeBetween(frontSteer, new THREE.Vector3(side * 0.085, 0.33, 0), new THREE.Vector3(side * 0.08, 0.52, -0.04), 0.033, M.frame, 8);
  }
  lean.add(frontSteer);
  const rearWheel = makeWheel(-0.72, false);
  lean.add(rearWheel);
  const rearFender = new THREE.Mesh(makeFenderGeometry(-0.72, 0.37, 0.18, 0.025, -1.05, 1.12), M.bodyDark);
  lean.add(rearFender);
  const rearTrim = new THREE.Mesh(makeFenderGeometry(-0.72, 0.385, 0.04, 0.01, -0.72, 1.0), M.orange);
  lean.add(rearTrim);

  // ---------------- chassis ----------------
  addMesh(lean, rounded(0.43, 0.07, 0.95, 0.045), M.bodyDark, 0, 0.47, -0.05);
  addMesh(lean, rounded(0.33, 0.025, 0.64, 0.015), M.rubber, 0, 0.51, -0.07);
  for (let k = 0; k < 6; k += 1) {
    addMesh(lean, new THREE.BoxGeometry(0.28, 0.006, 0.018), M.orange, 0, 0.527, -0.3 + k * 0.09);
  }
  addMesh(lean, rounded(0.34, 0.17, 0.65, 0.055), M.bodyDark, 0, 0.37, -0.06);
  for (const side of [-1, 1]) {
    addMesh(lean, new THREE.BoxGeometry(0.012, 0.032, 0.48), M.cyan, side * 0.173, 0.39, -0.03);
    for (let k = 0; k < 3; k += 1) {
      addMesh(lean, new THREE.BoxGeometry(0.012, 0.045, 0.025), M.bodyDark, side * 0.178, 0.34, -0.17 + k * 0.13);
    }
  }

  // 前腿盾 / 大灯 / 仪表 / 车把
  const shield = addMesh(lean, rounded(0.47, 0.62, 0.185, 0.09), M.body, 0, 0.92, 0.55);
  shield.rotation.x = -0.09;
  const shieldInset = addMesh(lean, rounded(0.31, 0.4, 0.06, 0.05), M.bodyDark, 0, 0.93, 0.655);
  shieldInset.rotation.x = -0.08;
  addMesh(lean, new THREE.BoxGeometry(0.075, 0.36, 0.012), M.orange, 0, 0.95, 0.696).rotation.x = -0.08;
  const headlight = addMesh(lean, rounded(0.27, 0.14, 0.06, 0.04), M.headlight, 0, 1.19, 0.665);
  addMesh(lean, new THREE.BoxGeometry(0.05, 0.05, 0.012), M.bodyDark, 0.1, 1.19, 0.7);
  addMesh(lean, new THREE.BoxGeometry(0.05, 0.05, 0.012), M.bodyDark, -0.1, 1.19, 0.7);
  for (const side of [-1, 1]) {
    addMesh(lean, new THREE.BoxGeometry(0.028, 0.16, 0.018), M.cyan, side * 0.175, 1.04, 0.67);
    addMesh(lean, new THREE.BoxGeometry(0.035, 0.026, 0.02), M.orange, side * 0.207, 0.86, 0.65);
  }
  tubeBetween(lean, new THREE.Vector3(0, 0.99, 0.48), new THREE.Vector3(0, 1.28, 0.38), 0.038, M.frame, 8);
  tubeBetween(lean, new THREE.Vector3(-0.37, 1.38, 0.38), new THREE.Vector3(0.37, 1.38, 0.38), 0.018, M.chrome, 8);
  for (const side of [-1, 1]) {
    tubeBetween(lean, new THREE.Vector3(side * 0.35, 1.38, 0.38), new THREE.Vector3(side * 0.43, 1.38, 0.38), 0.033, M.rubber, 8);
    tubeBetween(lean, new THREE.Vector3(side * 0.3, 1.39, 0.38), new THREE.Vector3(side * 0.38, 1.57, 0.32), 0.011, M.chrome, 6);
    const mirror = addMesh(lean, new THREE.SphereGeometry(0.055, 12, 8), M.chrome, side * 0.39, 1.59, 0.31);
    mirror.scale.set(1.0, 0.38, 0.76);
    addMesh(lean, new THREE.BoxGeometry(0.016, 0.026, 0.024), M.cyan, side * 0.425, 1.38, 0.38);
    tubeBetween(lean, new THREE.Vector3(side * 0.27, 1.37, 0.4), new THREE.Vector3(side * 0.33, 1.42, 0.5), 0.008, M.chrome, 6);
  }
  const dash = addMesh(lean, rounded(0.23, 0.12, 0.06, 0.025), M.bodyDark, 0, 1.275, 0.43);
  dash.rotation.x = -0.58;
  addMesh(lean, new THREE.PlaneGeometry(0.16, 0.06), M.cyan, 0, 1.31, 0.466).rotation.x = -0.58;
  const windscreen = addMesh(lean, new THREE.PlaneGeometry(0.42, 0.34), M.glass, 0, 1.53, 0.46);
  windscreen.rotation.x = -0.42;
  const seat = addMesh(lean, rounded(0.35, 0.13, 0.74, 0.065), M.seat, 0, 1.03, -0.39);
  addMesh(lean, rounded(0.34, 0.09, 0.25, 0.045), M.seat, 0, 1.09, -0.63);
  for (const side of [-1, 1]) {
    addMesh(lean, new THREE.BoxGeometry(0.008, 0.012, 0.58), M.orange, side * 0.176, 1.085, -0.42);
    const fairing = addMesh(lean, rounded(0.075, 0.34, 0.74, 0.035), M.body, side * 0.186, 0.78, -0.54);
    fairing.rotation.x = -0.04;
    addMesh(lean, new THREE.BoxGeometry(0.012, 0.035, 0.44), M.orange, side * 0.226, 0.8, -0.53);
    addMesh(lean, new THREE.BoxGeometry(0.012, 0.22, 0.6), M.bodyDark, side * 0.22, 0.62, -0.54);
  }
  addMesh(lean, rounded(0.24, 0.19, 0.2, 0.05), M.body, 0, 0.88, -0.99);
  addMesh(lean, new THREE.BoxGeometry(0.16, 0.04, 0.026), M.red, 0, 0.91, -1.1);
  addMesh(lean, new THREE.BoxGeometry(0.22, 0.028, 0.12), M.bodyDark, 0, 0.73, -1.1);
  const plate = addMesh(lean, new THREE.PlaneGeometry(0.18, 0.07), new THREE.MeshBasicMaterial({
    map: makeLabelTexture('A·07', { width: 512, height: 192, color: '#dffdff', glow: '#3feaff', background: 'rgba(5,9,15,.88)', border: 'rgba(78,233,255,.5)', font: '700 82px "Arial Narrow", sans-serif' }),
    transparent: true, toneMapped: false, side: THREE.DoubleSide
  }), 0, 0.74, -1.166);
  plate.rotation.y = Math.PI;

  // 后货架与外卖箱
  for (const side of [-1, 1]) {
    tubeBetween(lean, new THREE.Vector3(side * 0.17, 0.91, -0.62), new THREE.Vector3(side * 0.17, 0.91, -1.39), 0.014, M.chrome, 6);
    tubeBetween(lean, new THREE.Vector3(side * 0.17, 0.9, -1.0), new THREE.Vector3(side * 0.23, 0.67, -0.88), 0.012, M.chrome, 6);
  }
  tubeBetween(lean, new THREE.Vector3(-0.23, 0.91, -1.35), new THREE.Vector3(0.23, 0.91, -1.35), 0.012, M.chrome, 6);

  const box = addMesh(lean, rounded(0.6, 0.56, 0.54, 0.055), M.orange, 0, 1.27, -1.18);
  addMesh(lean, rounded(0.62, 0.045, 0.56, 0.018), M.bodyDark, 0, 1.565, -1.18);
  addMesh(lean, rounded(0.62, 0.045, 0.56, 0.018), M.bodyDark, 0, 0.985, -1.18);
  for (const side of [-1, 1]) {
    addMesh(lean, new THREE.BoxGeometry(0.018, 0.5, 0.03), M.bodyDark, side * 0.3, 1.27, -1.44);
    addMesh(lean, new THREE.BoxGeometry(0.018, 0.55, 0.035), M.bodyDark, side * 0.3, 1.27, -1.18);
  }
  tubeBetween(lean, new THREE.Vector3(-0.14, 1.6, -1.2), new THREE.Vector3(0.14, 1.6, -1.2), 0.018, M.rubber, 6);
  const decalMat = new THREE.MeshBasicMaterial({
    map: makeBoxDecal(), transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide
  });
  const backDecal = addMesh(lean, new THREE.PlaneGeometry(0.52, 0.52), decalMat, 0, 1.27, -1.456);
  backDecal.rotation.y = Math.PI;
  const sideDecalTex = makeLabelTexture('霓虹速运', {
    width: 512, height: 256, color: '#ffe09a', glow: '#ff8b2c', background: 'rgba(8,5,8,.82)',
    border: 'rgba(255,177,59,.75)', font: '800 98px "PingFang SC", "Hiragino Sans GB", sans-serif'
  });
  for (const side of [-1, 1]) {
    const sm = addMesh(lean, new THREE.PlaneGeometry(0.45, 0.24), new THREE.MeshBasicMaterial({
      map: sideDecalTex, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide
    }), side * 0.305, 1.3, -1.18);
    sm.rotation.y = side * Math.PI / 2;
  }
  addMesh(lean, new THREE.BoxGeometry(0.09, 0.03, 0.01), M.cyan, 0, 1.46, -1.464);
  for (const side of [-1, 1]) {
    addMesh(lean, new THREE.BoxGeometry(0.025, 0.5, 0.012), M.amber, side * 0.21, 1.27, -1.458);
  }

  // ---------------- rider ----------------
  const torso = addMesh(lean, new THREE.SphereGeometry(1, 20, 12), M.jacket, 0, 1.42, -0.16);
  torso.scale.set(0.245, 0.35, 0.18);
  torso.rotation.x = -0.19;
  const chest = addMesh(lean, rounded(0.28, 0.25, 0.08, 0.06), M.jacketPlate, 0, 1.44, 0.0);
  chest.rotation.x = -0.15;
  addMesh(lean, new THREE.BoxGeometry(0.11, 0.022, 0.012), M.cyan, 0, 1.48, 0.054);
  const collar = addMesh(lean, new THREE.TorusGeometry(0.128, 0.042, 7, 22), M.jacketPlate, 0, 1.67, -0.09);
  collar.rotation.x = Math.PI / 2 + 0.08;
  const collarGlow = addMesh(lean, new THREE.TorusGeometry(0.142, 0.009, 5, 22), M.cyan, 0, 1.7, -0.09);
  collarGlow.rotation.x = Math.PI / 2 + 0.08;
  tubeBetween(lean, new THREE.Vector3(0, 1.64, -0.08), new THREE.Vector3(0, 1.78, -0.02), 0.066, M.rubber, 8);

  const head = new THREE.Group();
  head.position.set(0, 1.94, 0.02);
  lean.add(head);
  const helmet = addMesh(head, new THREE.SphereGeometry(1, 24, 16), M.helmet, 0, 0, 0);
  helmet.scale.set(0.17, 0.185, 0.18);
  const crest = addMesh(head, new THREE.SphereGeometry(1, 14, 8), M.jacketPlate, 0, 0.1, -0.02);
  crest.scale.set(0.1, 0.16, 0.055);
  const visor = addMesh(head, new THREE.SphereGeometry(1, 20, 12), M.visor, 0, -0.005, 0.13);
  visor.scale.set(0.155, 0.095, 0.08);
  addMesh(head, new THREE.BoxGeometry(0.16, 0.014, 0.01), M.cyan, 0, 0.012, 0.223);
  for (const side of [-1, 1]) {
    const pod = addMesh(head, new THREE.SphereGeometry(0.048, 10, 8), M.bodyDark, side * 0.165, -0.02, -0.03);
    pod.scale.set(0.72, 1.0, 1.05);
    const earGlow = addMesh(head, new THREE.TorusGeometry(0.04, 0.007, 5, 18), M.cyan, side * 0.185, -0.02, -0.03);
    earGlow.rotation.y = Math.PI / 2;
  }
  addMesh(head, new THREE.SphereGeometry(0.025, 8, 6), M.red, 0, -0.1, -0.18);
  const fin = addMesh(head, new THREE.BoxGeometry(0.034, 0.13, 0.11), M.jacketPlate, 0, 0.15, -0.14);
  fin.rotation.x = 0.58;

  // 手臂：肩—肘—手，握住车把。左右分开以便跟随车把。
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Vector3(side * 0.235, 1.55, -0.06);
    const elbow = new THREE.Vector3(side * 0.34, 1.39, 0.21);
    const wrist = new THREE.Vector3(side * 0.35, 1.36, 0.35);
    addMesh(lean, new THREE.SphereGeometry(0.075, 10, 7), M.jacketPlate, shoulder.x, shoulder.y, shoulder.z);
    addMesh(lean, new THREE.SphereGeometry(0.063, 10, 7), M.jacketPlate, elbow.x, elbow.y, elbow.z);
    tubeBetween(lean, shoulder, elbow, 0.058, M.jacket, 7);
    tubeBetween(lean, elbow, wrist, 0.045, M.jacket, 7);
    tubeBetween(lean, new THREE.Vector3(wrist.x, wrist.y, wrist.z), new THREE.Vector3(side * 0.39, 1.37, 0.39), 0.041, M.glove, 7);
    addMesh(lean, new THREE.SphereGeometry(0.057, 10, 7), M.glove, side * 0.39, 1.37, 0.39).scale.set(1.0, 0.78, 1.1);
    addMesh(lean, new THREE.BoxGeometry(0.034, 0.03, 0.006), M.cyan, side * 0.39, 1.4, 0.426);
    // 腿
    const hip = new THREE.Vector3(side * 0.13, 1.12, -0.34);
    const knee = new THREE.Vector3(side * 0.21, 0.79, 0.15);
    const ankle = new THREE.Vector3(side * 0.215, 0.5, 0.3);
    addMesh(lean, new THREE.SphereGeometry(0.1, 10, 7), M.pants, hip.x, hip.y, hip.z).scale.set(1, 0.9, 1);
    addMesh(lean, new THREE.SphereGeometry(0.08, 9, 6), M.jacketPlate, knee.x, knee.y, knee.z).scale.set(1, 0.8, 0.9);
    tubeBetween(lean, hip, knee, 0.086, M.pants, 7);
    tubeBetween(lean, knee, ankle, 0.07, M.pants, 7);
    tubeBetween(lean, new THREE.Vector3(knee.x, knee.y + 0.02, knee.z), new THREE.Vector3(knee.x, knee.y - 0.015, knee.z + 0.01), 0.082, M.orange, 7);
    const boot = addMesh(lean, rounded(0.13, 0.1, 0.31, 0.04), M.glove, side * 0.215, 0.43, 0.38);
    boot.rotation.x = -0.1;
    addMesh(lean, new THREE.BoxGeometry(0.08, 0.014, 0.014), M.orange, side * 0.215, 0.42, 0.55);
  }

  // ---------------- scarf ----------------
  const scarf = buildScarf();
  lean.add(scarf.mesh);

  // ---------------- lights & contact effects ----------------
  const headlightLight = new THREE.SpotLight(0xd7fdff, 92, 34, 0.42, 0.68, 1.55);
  headlightLight.position.set(0, 1.18, 0.72);
  headlightLight.castShadow = false;
  const target = new THREE.Object3D();
  target.position.set(0, 0.35, 16);
  lean.add(target);
  headlightLight.target = target;
  lean.add(headlightLight);
  const tailLight = new THREE.PointLight(0xff2849, 1.35, 3.2, 2);
  tailLight.position.set(0, 0.91, -1.11);
  lean.add(tailLight);
  const under = new THREE.PointLight(0x30f1ff, 0.45, 2.4, 2);
  under.position.set(0, 0.24, 0.08);
  lean.add(under);
  // 相机侧的低强度冷色轮廓光：只照亮骑手背部和外卖箱边缘。
  const rimLight = new THREE.PointLight(0xbafcff, 3.1, 4.8, 2);
  rimLight.position.set(0, 2.45, -2.1);
  lean.add(rimLight);

  const coneMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0.014 } },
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
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float edge = smoothstep(0.0, 0.22, vUv.x) * 1.0 - smoothstep(0.78, 1.0, vUv.x);
        float fade = pow(1.0 - vUv.y, 1.4);
        float flicker = 0.85 + 0.15 * sin(uTime * 8.0 + vUv.y * 5.0);
        gl_FragColor = vec4(vec3(0.48, 0.82, 0.9), edge * fade * uOpacity * flicker);
      }
    `
  });
  const coneGeo = new THREE.CylinderGeometry(1.2, 0.05, 10.5, 18, 1, true);
  coneGeo.rotateX(Math.PI / 2);
  const lightCone = new THREE.Mesh(coneGeo, coneMat);
  lightCone.position.set(0, 0.94, 5.35);
  lean.add(lightCone);

  const shadowTex = canvasTexture(128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 3, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(0,0,0,.75)');
    g.addColorStop(0.55, 'rgba(0,0,0,.36)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
  const shadow = addMesh(root, new THREE.PlaneGeometry(1.5, 0.7), new THREE.MeshBasicMaterial({
    map: shadowTex, transparent: true, depthWrite: false, opacity: 0.78, toneMapped: false
  }), 0, 0.012, -0.06);
  shadow.rotation.x = -Math.PI / 2;
  const glowEllipse = addMesh(root, new THREE.PlaneGeometry(1.55, 0.9), new THREE.MeshBasicMaterial({
    map: glowTextureLocal(), color: 0x26e8ff, transparent: true, opacity: 0.045,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
  }), 0, 0.018, -0.05);
  glowEllipse.rotation.x = -Math.PI / 2;

  // 静态部件合批：同一材质的车体/骑手/车灯外壳在绘制前合并，
  // 保留车轮、转向组、头部、围巾和珍珠等独立动态节点。
  mergeStaticMeshes(rearWheel, new Set());
  mergeStaticMeshes(frontWheel, new Set());
  mergeStaticMeshes(head, new Set());
  mergeStaticMeshes(frontSteer, new Set([frontWheel]));
  mergeStaticMeshes(lean, new Set([frontSteer, rearWheel, head, scarf.mesh, lightCone]));

  const state = {
    wheelSpin: 0,
    steer: 0,
    lean: 0,
    bob: 0,
    time: 0,
    speed: 0,
    boundary: 0
  };

  return {
    root,
    lean,
    frontSteer,
    head,
    scarf,
    wheels,
    headlightLight,
    lightCone,
    materials: M,
    state,
    update(dt, time, speed, steer, boundary = 0) {
      state.time = time;
      state.speed = speed;
      state.steer = damp(state.steer, steer, 7, dt);
      state.wheelSpin += (speed / 0.305) * dt;
      for (const item of wheels) item.wheel.rotation.x = state.wheelSpin;
      frontSteer.rotation.y = state.steer * 0.29;
      const targetLean = -state.steer * Math.min(1, speed / 7) * 0.23 + boundary * 0.08;
      lean.rotation.z = damp(lean.rotation.z, targetLean, 4.5, dt);
      lean.rotation.x = damp(lean.rotation.x, -0.012 - Math.min(0.035, speed * 0.0012), 3, dt);
      const bob = Math.sin(time * (10 + speed * 0.65)) * Math.min(0.016, speed * 0.0011);
      state.bob = damp(state.bob, bob, 12, dt);
      root.position.y += state.bob * 0.35;
      head.rotation.y = Math.sin(time * 0.32) * 0.045;
      head.rotation.x = Math.sin(time * 0.23 + 1.1) * 0.02;
      scarf.update(time, speed);
      coneMat.uniforms.uTime.value = time;
      coneMat.uniforms.uOpacity.value = 0.011 + Math.min(0.009, speed * 0.0003);
      tailLight.intensity = 1.15 + Math.sin(time * 7) * 0.12;
      under.intensity = 0.38 + Math.sin(time * 4.2) * 0.05;
      headlightLight.intensity = 88 + Math.sin(time * 9.2) * 4;
      rimLight.intensity = 2.85 + Math.sin(time * 1.7) * 0.16;
    },
    dispose() {
      this.root.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          const list = Array.isArray(obj.material) ? obj.material : [obj.material];
          list.forEach((m) => m.dispose());
        }
      });
    }
  };
}

function glowTextureLocal() {
  return canvasTexture(128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(120,255,255,.8)');
    g.addColorStop(0.35, 'rgba(50,220,255,.25)');
    g.addColorStop(1, 'rgba(20,180,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

function buildScarf() {
  const segments = 26;
  const cols = 5;
  const positions = new Float32Array((segments + 1) * (cols + 1) * 3);
  const colors = new Float32Array((segments + 1) * (cols + 1) * 3);
  const indices = [];
  const color = new THREE.Color();
  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;
    for (let j = 0; j <= cols; j += 1) {
      const u = (j / cols) * 2 - 1;
      const idx = i * (cols + 1) + j;
      if (Math.abs(u) > 0.72) color.setHex(0xff7c26);
      else if (Math.abs(u) > 0.42) color.setHex(0xe41b3a);
      else color.setHex(0x9f0f2c);
      colors[idx * 3] = color.r;
      colors[idx * 3 + 1] = color.g;
      colors[idx * 3 + 2] = color.b;
    }
  }
  for (let i = 0; i < segments; i += 1) {
    for (let j = 0; j < cols; j += 1) {
      const a = i * (cols + 1) + j;
      const b = (i + 1) * (cols + 1) + j;
      indices.push(a, a + 1, b + 1, a, b + 1, b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.56,
    metalness: 0.16,
    emissive: 0x63000e,
    emissiveIntensity: 1.05,
    side: THREE.DoubleSide
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const anchor = new THREE.Vector3(-0.03, 1.7, -0.1);

  const update = (time, speed) => {
    const norm = clamp(speed / 30, 0, 1);
    const pos = geometry.getAttribute('position');
    for (let i = 0; i <= segments; i += 1) {
      const t = i / segments;
      const length = 1.65 + norm * 0.65;
      const wave = Math.sin(t * 6.2 - time * (4.8 + norm * 4.5));
      const wave2 = Math.sin(t * 12.5 - time * (7.1 + norm * 3.2) + 1.8);
      const width = (0.135 + t * 0.24) * (1 - t * 0.18);
      const centerX = anchor.x - t * (0.26 + norm * 0.17) + wave * 0.22 * t + wave2 * 0.045 * t;
      const centerY = anchor.y - t * 0.34 + norm * t * 0.27 + wave * (0.07 + norm * 0.12) * t;
      const centerZ = anchor.z - t * length;
      const twist = Math.sin(t * 4.0 - time * 3.1) * (0.28 + norm * 0.34) * t;
      for (let j = 0; j <= cols; j += 1) {
        const u = (j / cols) * 2 - 1;
        const idx = i * (cols + 1) + j;
        const taper = 1 - t * 0.24;
        const x = centerX + u * width * Math.cos(twist) * taper;
        const y = centerY + u * width * Math.sin(twist) * 0.5 + Math.sin(t * 17 - time * 9.2 + u * 2.2) * 0.018 * t * (0.3 + norm);
        const z = centerZ + u * width * Math.sin(twist) * 0.12;
        pos.setXYZ(idx, x, y, z);
      }
    }
    pos.needsUpdate = true;
    geometry.computeVertexNormals();
  };
  update(0, 0);
  return { mesh, update };
}

export function createRider() {
  return makeArmature();
}
