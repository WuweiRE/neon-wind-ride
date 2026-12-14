import * as THREE from 'three';
import { clamp, glowTexture } from './utils.js';
import { mergeStaticMeshes } from './merge.js';

const UP = new THREE.Vector3(0, 1, 0);
const N = 32;
const SEGMENT_SPACING = 1.05;

function standard(color, emissive, intensity = 1, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity: intensity,
    metalness: opts.metalness ?? 0.55,
    roughness: opts.roughness ?? 0.27,
    side: opts.side ?? THREE.FrontSide,
    envMapIntensity: opts.envMapIntensity ?? 1.1
  });
}

function makeFinGeometry() {
  const positions = [
    0, 0, -0.62, 0, 0, 0.52, 0, 1.22, -0.32,
    0, 0.82, -0.86, 0, 0.25, -0.98
  ];
  const faces = [
    0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(faces);
  g.computeVertexNormals();
  return g;
}

function makeTube(points, radius, material, radialSegments = 6) {
  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, 26, radius, radialSegments, false);
  return new THREE.Mesh(geo, material);
}

class Dragon {
  constructor(scene, track) {
    this.scene = scene;
    this.track = track;
    this.group = new THREE.Group();
    this.group.name = 'DataDragon';
    scene.add(this.group);
    this.time = 0;
    this.playerProgress = track.startDistance;
    this.headPosition = new THREE.Vector3();
    this.previousHead = new THREE.Vector3();
    this.headDirection = new THREE.Vector3(0, 0.1, 1).normalize();
    this.trail = [];
    this.initialized = false;

    this.materials = {
      body: standard(0x06303d, 0x00c8f2, 1.55, { roughness: 0.25, metalness: 0.58 }),
      bodyViolet: standard(0x100b34, 0x5a2dff, 1.0, { roughness: 0.3, metalness: 0.55 }),
      belly: standard(0x3e1a06, 0xff8a1f, 1.85, { roughness: 0.35, metalness: 0.32 }),
      fin: standard(0x4c1504, 0xff5b19, 2.1, { roughness: 0.32, metalness: 0.28, side: THREE.DoubleSide }),
      ring: standard(0x3c1b04, 0xffb338, 1.75, { roughness: 0.28, metalness: 0.5 }),
      horn: standard(0x4b2b0b, 0xffd05c, 1.45, { roughness: 0.28, metalness: 0.4 }),
      whisker: standard(0x08303c, 0x8ffcff, 2.0, { roughness: 0.2, metalness: 0.2 }),
      eye: new THREE.MeshBasicMaterial({ color: 0xfff4c7, toneMapped: false }),
      slit: new THREE.MeshBasicMaterial({ color: 0xff8a25, toneMapped: false }),
      fang: new THREE.MeshBasicMaterial({ color: 0xfffddf, toneMapped: false }),
      mouth: new THREE.MeshBasicMaterial({ color: 0xffa62c, toneMapped: false }),
      pearl: new THREE.MeshBasicMaterial({ color: 0xffdf7c, toneMapped: false })
    };

    this.buildBody();
    this.buildHead();
    this.buildTail();
    this.buildAura();
    this.reset(track.startDistance);
  }

  targetFor(playerProgress, time) {
    const s = clamp(
      playerProgress + 102 + 25 * Math.sin(time * 0.23 + 0.4),
      this.track.startDistance + 35,
      this.track.finishDistance + 75
    );
    const frame = this.track.sampleAt(s);
    const lateral = -26 + 22 * Math.sin(time * 0.17 + 0.7) + 6 * Math.sin(time * 0.43);
    const height = 16 + 6 * Math.sin(time * 0.34 + 1.2) + 3 * Math.sin(time * 0.83);
    const target = new THREE.Vector3().copy(frame.position)
      .addScaledVector(frame.right, lateral)
      .addScaledVector(UP, height);
    return { target, frame };
  }

  reset(playerProgress = this.track.startDistance) {
    this.playerProgress = playerProgress;
    const { target, frame } = this.targetFor(playerProgress, 0);
    this.headPosition.copy(target);
    this.previousHead.copy(target);
    this.headDirection.copy(frame.tangent).normalize();
    this.trail = [];
    // 预铺尾部，避免开局出现只有龙头的空档。
    for (let i = 0; i < 85; i += 1) {
      const distance = i * 0.62;
      const p = target.clone()
        .addScaledVector(frame.tangent, -distance)
        .addScaledVector(frame.right, Math.sin(i * 0.26) * 1.4 * (i / 85))
        .addScaledVector(UP, Math.sin(i * 0.17) * 0.8 * (i / 85));
      this.trail.push({ pos: p, d: distance });
    }
    this.initialized = true;
    this.update(0.016, 0, playerProgress, true);
  }

  buildBody() {
    const bodyGeo = new THREE.SphereGeometry(1, 18, 12);
    const bellyGeo = new THREE.SphereGeometry(1, 14, 9);
    const finGeo = makeFinGeometry();
    const ringGeo = new THREE.TorusGeometry(1, 0.045, 5, 26);
    this.bodyCyan = new THREE.InstancedMesh(bodyGeo, this.materials.body, N);
    this.bodyViolet = new THREE.InstancedMesh(bodyGeo, this.materials.bodyViolet, N);
    this.outlineMesh = new THREE.InstancedMesh(
      bodyGeo,
      new THREE.MeshBasicMaterial({
        color: 0x55efff, transparent: true, opacity: 0.115,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
      }),
      N
    );
    this.bellyMesh = new THREE.InstancedMesh(bellyGeo, this.materials.belly, N);
    this.finMesh = new THREE.InstancedMesh(finGeo, this.materials.fin, N);
    this.ringMesh = new THREE.InstancedMesh(ringGeo, this.materials.ring, N);
    this.bodyCyan.frustumCulled = false;
    this.bodyViolet.frustumCulled = false;
    this.outlineMesh.frustumCulled = false;
    this.bellyMesh.frustumCulled = false;
    this.finMesh.frustumCulled = false;
    this.ringMesh.frustumCulled = false;
    this.segments = new Array(N).fill(null).map(() => ({
      position: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      radius: 1,
      visible: true,
      violet: false
    }));
    this.group.add(this.bodyCyan, this.bodyViolet, this.outlineMesh, this.bellyMesh, this.finMesh, this.ringMesh);
  }

  buildHead() {
    const head = new THREE.Group();
    this.headGroup = head;
    this.group.add(head);
    this.headGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture(128), color: 0x45e8ff, transparent: true, opacity: 0.11,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
    }));
    this.headGlow.scale.set(10, 6.5, 1);
    this.headGlow.position.set(0, 0.45, -0.4);
    head.add(this.headGlow);
    this.headFill = new THREE.PointLight(0x42e6ff, 16, 28, 2);
    this.headFill.position.set(0, 0.2, 0);
    head.add(this.headFill);

    const skull = new THREE.Mesh(new THREE.SphereGeometry(1, 26, 16), this.materials.body);
    skull.scale.set(1.35, 1.05, 1.55);
    skull.position.z = 0.55;
    head.add(skull);
    const brow = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), this.materials.body);
    brow.scale.set(1.05, 0.46, 0.9);
    brow.position.set(0, 0.55, 0.92);
    head.add(brow);
    const snout = new THREE.Mesh(new THREE.SphereGeometry(1, 22, 12), this.materials.body);
    snout.scale.set(0.8, 0.55, 1.5);
    snout.position.set(0, 0.05, 2.15);
    head.add(snout);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), this.materials.body);
    nose.scale.set(0.62, 0.42, 0.5);
    nose.position.set(0, 0.1, 3.25);
    head.add(nose);
    const jaw = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 10), this.materials.belly);
    jaw.scale.set(0.74, 0.24, 1.43);
    jaw.position.set(0, -0.56, 2.02);
    head.add(jaw);
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.06, 0.7), this.materials.mouth);
    mouth.position.set(0, -0.33, 2.55);
    head.add(mouth);

    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i += 1) {
        const fang = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.42, 5), this.materials.fang);
        fang.position.set(side * (0.18 + i * 0.2), -0.34, 2.08 + i * 0.22);
        fang.rotation.z = Math.PI;
        head.add(fang);
      }
    }

    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 8), this.materials.eye);
      eye.position.set(side * 0.72, 0.42, 1.47);
      eye.scale.set(1, 0.72, 1.1);
      head.add(eye);
      const slit = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.2, 0.035), this.materials.slit);
      slit.position.set(side * 0.72, 0.42, 1.64);
      head.add(slit);
      const browSpike = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.55, 4), this.materials.horn);
      browSpike.position.set(side * 0.62, 0.86, 1.1);
      browSpike.rotation.x = -0.36;
      browSpike.rotation.z = side * 0.3;
      head.add(browSpike);
    }

    // 鹿角：左右各一根主枝 + 一根分叉。全部为弧度可辨的几何，不用贴图。
    for (const side of [-1, 1]) {
      const hornPoints = [
        new THREE.Vector3(side * 0.58, 0.65, 0.45),
        new THREE.Vector3(side * 0.95, 1.35, 0.15),
        new THREE.Vector3(side * 1.25, 1.86, -0.35),
        new THREE.Vector3(side * 1.34, 2.2, -1.15),
        new THREE.Vector3(side * 1.09, 2.32, -1.85)
      ];
      head.add(makeTube(hornPoints, 0.085, this.materials.horn));
      const branch = [
        new THREE.Vector3(side * 1.02, 1.5, 0.05),
        new THREE.Vector3(side * 1.55, 1.86, -0.3),
        new THREE.Vector3(side * 1.78, 1.76, -0.9)
      ];
      head.add(makeTube(branch, 0.055, this.materials.horn));
      // 长须
      const whisker = [
        new THREE.Vector3(side * 0.55, -0.22, 2.95),
        new THREE.Vector3(side * 1.1, -0.65, 2.2),
        new THREE.Vector3(side * 1.85, -0.5, 1.1),
        new THREE.Vector3(side * 2.4, 0.2, 0.1),
        new THREE.Vector3(side * 2.1, 0.75, -1.0)
      ];
      head.add(makeTube(whisker, 0.026, this.materials.whisker, 4));
      // 腮鳍
      const cheek = new THREE.Mesh(makeFinGeometry(), this.materials.fin);
      cheek.scale.set(1.1, 1.15, 1.0);
      cheek.position.set(side * 0.88, -0.13, 0.75);
      cheek.rotation.z = side * 1.15;
      cheek.rotation.y = side * 0.2;
      head.add(cheek);
    }

    // 后颈鳍与太阳珠。
    for (let i = 0; i < 4; i += 1) {
      const fin = new THREE.Mesh(makeFinGeometry(), this.materials.fin);
      fin.scale.set(1.2 - i * 0.12, 1.0 + i * 0.12, 1.1);
      fin.position.set(0, 0.76 - i * 0.04, 0.1 - i * 0.55);
      fin.rotation.x = -0.08;
      head.add(fin);
    }

    const pearlRoot = new THREE.Group();
    pearlRoot.position.set(0, 0.85, 4.15);
    head.add(pearlRoot);
    this.pearlRoot = pearlRoot;
    const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.52, 20, 12), this.materials.pearl);
    pearlRoot.add(pearl);
    const pearlGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture(128), color: 0xffca52, transparent: true, opacity: 0.7,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
    }));
    pearlGlow.scale.set(4.2, 4.2, 1);
    pearlRoot.add(pearlGlow);
    for (let i = 0; i < 2; i += 1) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.79 + i * 0.34, 0.022, 5, 36),
        this.materials.ring
      );
      ring.rotation.set(Math.PI / 2.3 + i * 0.4, i * 0.8, i * 0.4);
      pearlRoot.add(ring);
    }
    this.pearlLight = new THREE.PointLight(0xffcf62, 18, 40, 2);
    this.pearlLight.position.set(0, 0.85, 4.1);
    head.add(this.pearlLight);

    // 头部有体积地缩放，让它在 100 米外仍然有很强的辨识度。
    head.scale.setScalar(1.25);
    mergeStaticMeshes(head, new Set([pearlRoot]));
  }

  buildTail() {
    const tail = new THREE.Group();
    this.tailGroup = tail;
    this.group.add(tail);
    this.tailFins = [];
    for (let i = 0; i < 3; i += 1) {
      const fin = new THREE.Mesh(makeFinGeometry(), this.materials.fin);
      fin.scale.set(1.5, 1.55, 1.8);
      fin.rotation.set(0, i === 0 ? 0 : Math.PI / 2, (i - 1) * 0.55);
      tail.add(fin);
      this.tailFins.push(fin);
    }
    this.tailGroup.scale.setScalar(1);
  }

  buildAura() {
    const positions = [];
    const colors = [];
    const count = 140;
    const rng = (() => {
      let seed = 1203;
      return () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };
    })();
    for (let i = 0; i < count; i += 1) {
      const t = i / count;
      positions.push(
        (rng() - 0.5) * 3.2,
        (rng() - 0.5) * 3.2,
        -t * N * SEGMENT_SPACING * 0.82
      );
      const c = new THREE.Color(i % 7 === 0 ? 0xffa23a : 0x25dfff);
      colors.push(c.r, c.g, c.b);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.13,
      map: glowTexture(64),
      transparent: true,
      opacity: 0.56,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
      toneMapped: false
    });
    this.aura = new THREE.Points(geo, mat);
    this.aura.frustumCulled = false;
    this.group.add(this.aura);
  }

  sampleTrail(distance) {
    const trail = this.trail;
    if (!trail.length) return this.headPosition;
    if (distance <= 0) return trail[0].pos;
    for (let i = 0; i < trail.length - 1; i += 1) {
      const a = trail[i];
      const b = trail[i + 1];
      if (a.d <= distance && b.d >= distance) {
        const t = (distance - a.d) / Math.max(0.0001, b.d - a.d);
        return new THREE.Vector3().lerpVectors(a.pos, b.pos, t);
      }
    }
    return trail[trail.length - 1].pos;
  }

  update(dt, time, playerProgress, forced = false) {
    this.time = time;
    this.playerProgress = playerProgress;
    const { target } = this.targetFor(playerProgress, time);
    this.previousHead.copy(this.headPosition);
    const follow = 1 - Math.exp(-dt * (forced ? 40 : 1.55));
    if (!this.initialized) this.headPosition.copy(target);
    else this.headPosition.lerp(target, follow);
    const motion = new THREE.Vector3().subVectors(this.headPosition, this.previousHead);
    if (motion.lengthSq() > 0.000001) {
      const desiredDir = motion.normalize();
      this.headDirection.lerp(desiredDir, 1 - Math.exp(-dt * 2.2)).normalize();
    }

    // 更新发光的尾部轨迹。每帧只追加一个头部采样点，开销很小。
    const moved = this.previousHead.distanceTo(this.headPosition);
    if (moved > 0.015) {
      for (const p of this.trail) p.d += moved;
      this.trail.unshift({ pos: this.headPosition.clone(), d: 0 });
      const maxDistance = N * SEGMENT_SPACING + 12;
      while (this.trail.length > 2 && this.trail[this.trail.length - 1].d > maxDistance) this.trail.pop();
    }

    const bodyOrientation = new THREE.Object3D();
    const next = new THREE.Vector3();
    let cyanCount = 0;
    let violetCount = 0;
    for (let i = 0; i < N; i += 1) {
      const distance = (i + 0.5) * SEGMENT_SPACING;
      const pos = this.sampleTrail(distance);
      const closer = this.sampleTrail(Math.max(0, distance - SEGMENT_SPACING * 0.9));
      const q = new THREE.Quaternion();
      bodyOrientation.position.copy(pos);
      bodyOrientation.lookAt(closer);
      q.copy(bodyOrientation.quaternion);
      const s = i / (N - 1);
      const radius = 0.34 + 1.36 * Math.pow(1 - s, 0.42);
      const violet = i % 6 === 4;
      const scale = new THREE.Vector3(radius, radius * 0.92, SEGMENT_SPACING * 0.68);
      bodyOrientation.scale.copy(scale);
      bodyOrientation.updateMatrix();
      const mesh = violet ? this.bodyViolet : this.bodyCyan;
      const idx = violet ? violetCount++ : cyanCount++;
      mesh.setMatrixAt(idx, bodyOrientation.matrix);
      bodyOrientation.scale.set(radius * 1.055, radius * 0.98, SEGMENT_SPACING * 0.71);
      bodyOrientation.updateMatrix();
      this.outlineMesh.setMatrixAt(i, bodyOrientation.matrix);
      this.segments[i].position.copy(pos);
      this.segments[i].quat.copy(q);
      this.segments[i].radius = radius;

      // 腹部甲片
      bodyOrientation.position.copy(pos).addScaledVector(UP, -radius * 0.58);
      bodyOrientation.quaternion.copy(q);
      bodyOrientation.scale.set(radius * 0.52, radius * 0.28, SEGMENT_SPACING * 0.55);
      bodyOrientation.updateMatrix();
      this.bellyMesh.setMatrixAt(i, bodyOrientation.matrix);

      // 背鳍
      bodyOrientation.position.copy(pos).addScaledVector(UP, radius * 0.78);
      bodyOrientation.quaternion.copy(q);
      bodyOrientation.scale.set(radius * 0.9, radius * 0.95, radius * 1.15);
      bodyOrientation.updateMatrix();
      this.finMesh.setMatrixAt(i, bodyOrientation.matrix);

      // 环状数据骨节
      bodyOrientation.position.copy(pos);
      bodyOrientation.quaternion.copy(q);
      bodyOrientation.scale.setScalar(radius * 1.015);
      bodyOrientation.updateMatrix();
      this.ringMesh.setMatrixAt(i, bodyOrientation.matrix);
    }
    // 未用到的实例压缩到 0 尺度，避免残影。
    for (let i = cyanCount; i < N; i += 1) {
      bodyOrientation.position.copy(this.headPosition);
      bodyOrientation.scale.setScalar(0);
      bodyOrientation.updateMatrix();
      this.bodyCyan.setMatrixAt(i, bodyOrientation.matrix);
    }
    for (let i = violetCount; i < N; i += 1) {
      bodyOrientation.position.copy(this.headPosition);
      bodyOrientation.scale.setScalar(0);
      bodyOrientation.updateMatrix();
      this.bodyViolet.setMatrixAt(i, bodyOrientation.matrix);
    }
    this.bodyCyan.instanceMatrix.needsUpdate = true;
    this.bodyViolet.instanceMatrix.needsUpdate = true;
    this.outlineMesh.instanceMatrix.needsUpdate = true;
    this.bellyMesh.instanceMatrix.needsUpdate = true;
    this.finMesh.instanceMatrix.needsUpdate = true;
    this.ringMesh.instanceMatrix.needsUpdate = true;

    // 头部朝向运动方向，带一点侧倾与点头。
    this.headGroup.position.copy(this.headPosition);
    const headTarget = this.headPosition.clone().add(this.headDirection);
    this.headGroup.up.copy(UP);
    this.headGroup.lookAt(headTarget);
    this.headGroup.rotateZ(Math.sin(time * 0.7) * 0.17 + Math.sin(time * 0.23) * 0.08);
    this.headGroup.rotateX(Math.sin(time * 0.54) * 0.035);
    this.headGroup.position.y += Math.sin(time * 0.8) * 0.22;
    this.pearlRoot.rotation.y = time * 0.75;
    this.pearlRoot.rotation.z = Math.sin(time * 0.9) * 0.22;
    this.pearlLight.intensity = 15 + Math.sin(time * 4.1) * 3;
    this.headFill.intensity = 14 + Math.sin(time * 3.3) * 2.2;
    this.headGlow.material.opacity = 0.09 + Math.sin(time * 2.4) * 0.025;

    // 尾鳍跟随最后一段，保持展开。
    const tailPos = this.sampleTrail(N * SEGMENT_SPACING);
    this.tailGroup.position.copy(tailPos);
    const tailAhead = this.sampleTrail(N * SEGMENT_SPACING - 1.1);
    this.tailGroup.lookAt(tailAhead);
    this.tailGroup.scale.setScalar(0.9);
    this.tailFins.forEach((fin, i) => {
      fin.rotation.z = (i - 1) * 0.44 + Math.sin(time * 1.3 + i) * 0.08;
    });

    this.aura.position.copy(this.headPosition);
    this.aura.quaternion.copy(this.headGroup.quaternion);
    this.aura.position.y += Math.sin(time * 1.2) * 0.2;
    if (this.aura.material) this.aura.material.opacity = 0.42 + Math.sin(time * 2.1) * 0.12;
  }

  distanceTo(position) {
    return this.headPosition.distanceTo(position);
  }
}

export function createDragon(scene, track) {
  return new Dragon(scene, track);
}
