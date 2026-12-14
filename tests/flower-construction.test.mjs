// 真实执行花朵构造路径：Three r187 的 IcosahedronGeometry 是非索引几何。
// 本回归会构建整片花田/环境，而不是搜索源码字符串。
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { installCanvasMock } from './canvas-mock.mjs';

installCanvasMock();

const { createTrack } = await import('../src/track.js');
const { createEnvironment } = await import('../src/environment.js');

const scene = new THREE.Scene();
const track = createTrack();
const environment = createEnvironment(scene, null, track, 'high');

assert.ok(environment.flowers?.isInstancedMesh, '花田应为 InstancedMesh');
assert.ok(environment.flowers.count >= 900, `花量过低 ${environment.flowers.count}`);
assert.ok(Array.isArray(environment.flowers.material) && environment.flowers.material.length >= 6, '花材质组缺失');
assert.equal(environment.flowerStats.total, environment.flowers.count);
assert.ok(environment.flowerStats.left >= 400, '左侧花量不足');
assert.ok(environment.flowerStats.right >= 400, '右侧花量不足');
assert.equal(environment.flowerStats.left, environment.flowerStats.right, '左右花量应均等');

// 所有实例矩阵必须有限，并且覆盖足够长的路线与两侧。
const matrix = new THREE.Matrix4();
const position = new THREE.Vector3();
let minZ = Infinity;
let maxZ = -Infinity;
let minX = Infinity;
let maxX = -Infinity;
for (let i = 0; i < environment.flowers.count; i += 1) {
  environment.flowers.getMatrixAt(i, matrix);
  assert.ok(matrix.elements.every(Number.isFinite), `花实例 ${i} 矩阵非法`);
  position.setFromMatrixPosition(matrix);
  minZ = Math.min(minZ, position.z);
  maxZ = Math.max(maxZ, position.z);
  minX = Math.min(minX, position.x);
  maxX = Math.max(maxX, position.x);
}
assert.ok(maxZ - minZ > 300, `花田纵向覆盖不足 ${maxZ - minZ}`);
assert.ok(maxX - minX > 20, `花田横向覆盖不足 ${maxX - minX}`);

// 同一回归覆盖用户报告的贴图接入与 UV 问题。
assert.ok(environment.road?.material?.map, '道路缺少 asphalt map');
assert.equal(environment.road.material.map, environment.textures.asphalt, '道路未接入 asphalt 纹理');
assert.ok(environment.road.geometry.getAttribute('uv'), '道路缺少 UV');
assert.ok(environment.road.material.bumpMap, '道路缺少 bumpMap');
assert.ok(environment.road.material.roughness > 0.35, '湿路反射应被控制');
assert.ok(environment.road.material.envMapIntensity < 0.5, '湿路环境反射过强');

// 地面实例几何与 index 回退路径必须能完整构建（coreI === null 的历史崩溃点）。
assert.ok(environment.flowers.geometry.getAttribute('position').count > 0);
assert.ok(environment.flowers.geometry.index, '花几何应完成索引合并');

console.log(JSON.stringify({
  ok: true,
  flowers: environment.flowers.count,
  banks: environment.flowerStats,
  xSpan: Number((maxX - minX).toFixed(1)),
  zSpan: Number((maxZ - minZ).toFixed(1)),
  roadMap: Boolean(environment.road.material.map),
  roadMetalness: environment.road.material.metalness,
  roadRoughness: environment.road.material.roughness,
  roadEnvIntensity: environment.road.material.envMapIntensity
}, null, 2));
