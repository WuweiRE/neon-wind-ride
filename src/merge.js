import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * 将同一父级下、材质相同的静态网格合并，减少 draw call。
 * 排除集合中的节点及其子树（例如车轮、头部、围巾等仍需独立动画的部件）。
 * 透明材质和 ShaderMaterial 不参与合并，以免改变排序与着色。
 */
export function mergeStaticMeshes(parent, exclude = new Set()) {
  parent.updateWorldMatrix(true, true);
  const inverseParent = new THREE.Matrix4().copy(parent.matrixWorld).invert();
  const buckets = new Map();
  const matrix = new THREE.Matrix4();

  parent.traverse((object) => {
    if (object === parent) return;
    let ancestor = object;
    while (ancestor && ancestor !== parent) {
      if (exclude.has(ancestor)) return;
      ancestor = ancestor.parent;
    }
    if (!object.isMesh || object.isSkinnedMesh) return;
    if (Array.isArray(object.material)) return;
    if (!object.material || object.material.transparent || object.material.isShaderMaterial) return;
    if (object.geometry.getAttribute('position') == null) return;
    let bucket = buckets.get(object.material);
    if (!bucket) {
      bucket = { geometries: [], meshes: [] };
      buckets.set(object.material, bucket);
    }
    const clone = object.geometry.clone();
    const geometry = clone.index ? clone.toNonIndexed() : clone;
    if (geometry !== clone) clone.dispose();
    if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
    if (!geometry.getAttribute('uv')) {
      const count = geometry.getAttribute('position').count;
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
    }
    for (const attribute of Object.keys(geometry.attributes)) {
      if (!['position', 'normal', 'uv'].includes(attribute)) geometry.deleteAttribute(attribute);
    }
    geometry.clearGroups();
    matrix.multiplyMatrices(inverseParent, object.matrixWorld);
    geometry.applyMatrix4(matrix);
    bucket.geometries.push(geometry);
    bucket.meshes.push(object);
  });

  for (const [material, bucket] of buckets) {
    if (bucket.meshes.length < 2) {
      bucket.geometries.forEach((geometry) => geometry.dispose());
      continue;
    }
    const merged = mergeGeometries(bucket.geometries, false);
    if (!merged) {
      bucket.geometries.forEach((geometry) => geometry.dispose());
      continue;
    }
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `Merged_${material.name || material.type}`;
    bucket.meshes.forEach((source) => source.removeFromParent());
    bucket.geometries.forEach((geometry) => geometry.dispose());
    parent.add(mesh);
  }
}
