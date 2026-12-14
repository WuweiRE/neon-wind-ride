// 不启动浏览器：用 Canvas 2D mock 构建全部程序化模型/场景对象，
// 验证几何/材质/实例化/逐帧更新不会抛出运行时异常。
import * as THREE from 'three';
import { installCanvasMock } from '../tests/canvas-mock.mjs';

installCanvasMock();

const { createTrack } = await import('../src/track.js');
const { CONFIG } = await import('../src/config.js');
const { createEnvironment } = await import('../src/environment.js');
const { createRider } = await import('../src/rider.js');
const { createDragon } = await import('../src/dragon.js');
const { Effects } = await import('../src/effects.js');

const scene = new THREE.Scene();
const track = createTrack();
const environment = createEnvironment(scene, null, track, 'high');
const rider = createRider();
scene.add(rider.root);
const dragon = createDragon(scene, track);
const effects = new Effects(scene, 'high');

const player = track.pointAt(track.startDistance, 0, 0.04);
for (let frame = 0; frame < 120; frame += 1) {
  const t = frame / 60;
  environment.update(1 / 60, t, player, track.startDistance + frame * 0.2);
  rider.update(1 / 60, t, 18, 0.25, 0);
  dragon.update(1 / 60, t, track.startDistance + frame * 0.3);
  effects.update(1 / 60, t, player, 18);
}
effects.burst(player, 0xffcc55, 24, 1);
effects.update(1 / 60, 2, player, 18);
rider.root.position.copy(player);
rider.root.rotation.y = track.yawAt(track.startDistance);

let objects = 0;
let meshes = 0;
let instanced = 0;
let triangles = 0;
let instances = 0;
scene.traverse((object) => {
  objects += 1;
  if (object.isMesh) {
    meshes += 1;
    const index = object.geometry?.getIndex();
    const pos = object.geometry?.getAttribute('position');
    const tri = index ? index.count / 3 : pos ? pos.count / 3 : 0;
    if (object.isInstancedMesh) {
      instanced += 1;
      instances += object.count;
      triangles += tri * object.count;
    } else {
      triangles += tri;
    }
  }
});

if (!environment.flowers?.isInstancedMesh) throw new Error('flower field missing');
if (environment.flowers.count < 600) throw new Error(`flower count too low: ${environment.flowers.count}`);
if (!environment.flowerStats || environment.flowerStats.left < 250 || environment.flowerStats.right < 250) {
  throw new Error(`flower banks not balanced: ${JSON.stringify(environment.flowerStats)}`);
}
if (environment.flowerStats.left !== environment.flowerStats.right) throw new Error('flower banks asymmetric');
if (!environment.road?.material?.map) throw new Error('wet road texture missing');
if (!environment.road.geometry.getAttribute('uv')) throw new Error('wet road UV missing');
const pickups = environment.pickups.objects;
if (pickups.length !== 9) throw new Error(`pickup count ${pickups.length}`);
for (let i = 0; i < pickups.length; i += 1) {
  const item = pickups[i];
  if (!Number.isFinite(item.distance) || item.distance < track.startDistance || item.distance > track.finishDistance) {
    throw new Error(`pickup ${i} distance out of route`);
  }
  if (Math.abs(item.lateral) > CONFIG.rideHalfWidth) throw new Error(`pickup ${i} outside road`);
  if (i > 0 && item.distance <= pickups[i - 1].distance) throw new Error('pickup order invalid');
}
for (let i = 1; i < dragon.trail.length; i += 1) {
  if (dragon.trail[i].d < dragon.trail[i - 1].d) throw new Error('dragon trail order invalid');
}
if (!Number.isFinite(dragon.headPosition.x + dragon.headPosition.y + dragon.headPosition.z)) throw new Error('dragon position invalid');
if (environment.water.material.uniforms.uTime.value <= 0) throw new Error('water shader not animated');
if (!environment.water || !environment.water.material) throw new Error('water missing');
if (!rider.scarf?.mesh) throw new Error('scarf missing');
if (dragon.segments.length !== 32) throw new Error('dragon body mismatch');
const sampleMatrix = new THREE.Matrix4();
dragon.bodyCyan.getMatrixAt(0, sampleMatrix);
if (!sampleMatrix.elements.every(Number.isFinite)) throw new Error('dragon matrix invalid');
const scarfPos = rider.scarf.mesh.geometry.getAttribute('position');
if (!scarfPos || !Array.from(scarfPos.array).every(Number.isFinite)) throw new Error('scarf positions invalid');

let topReport = [];
scene.children.forEach((child) => {
  let meshesInChild = 0;
  child.traverse((o) => { if (o.isMesh) meshesInChild += 1; });
  topReport.push({ name: child.name || child.type, meshes: meshesInChild });
});

console.log(JSON.stringify({
  ok: true,
  topLevel: topReport,
  objects,
  meshes,
  instancedMeshes: instanced,
  instances,
  approximateTriangles: Math.round(triangles),
  flowers: environment.flowers.count,
  flowerBanks: environment.flowerStats,
  roadMap: Boolean(environment.road.material.map),
  pickups: pickups.length,
  dragonSegments: dragon.segments.length,
  sourceSample: track.startDistance,
  finish: track.finishDistance
}, null, 2));
