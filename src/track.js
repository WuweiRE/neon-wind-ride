import * as THREE from 'three';
import { CONFIG } from './config.js';
import { clamp } from './utils.js';

const UP = new THREE.Vector3(0, 1, 0);

// 道路是作者自绘的弧长参数化样条。所有场景物件都通过里程桩放置，
// 因而不依赖外部地图、贴图或第三方场景。
const CONTROL_POINTS = [
  [0, -80, 0.55],
  [0, 0, 0.62],
  [18, 85, 0.72],
  [2, 170, 0.82],
  [-38, 255, 0.9],
  [-20, 340, 1.12],
  [38, 420, 1.66],
  [56, 505, 2.22],
  [15, 590, 2.62],
  [-30, 675, 2.7],
  [-52, 755, 2.68],
  [-15, 835, 2.44],
  [30, 915, 1.98],
  [12, 990, 1.28],
  [-20, 1070, 0.76]
].map(([x, z, y]) => new THREE.Vector3(x, y, z));

export class Track {
  constructor() {
    this.curve = new THREE.CatmullRomCurve3(CONTROL_POINTS, false, 'centripetal', 0.5);
    this.curve.arcLengthDivisions = 1800;
    this.length = this.curve.getLength();
    this.step = 2;
    this.frames = [];
    this.sampleCount = Math.ceil(this.length / this.step);
    for (let i = 0; i <= this.sampleCount; i += 1) {
      const s = (i / this.sampleCount) * this.length;
      const t = i / this.sampleCount;
      const position = this.curve.getPointAt(t);
      const tangent = this.curve.getTangentAt(t).normalize();
      const right = new THREE.Vector3().crossVectors(UP, tangent).normalize();
      this.frames.push({
        s,
        position,
        tangent,
        right,
        yaw: Math.atan2(tangent.x, tangent.z)
      });
    }
    this.startDistance = CONFIG.routeStart;
    this.finishDistance = this.length - CONFIG.routeFinishOffset;
    this.rideLength = this.finishDistance - this.startDistance;
    this.minimap = this.makeMinimapPoints(150);
    this._sample = {
      position: new THREE.Vector3(),
      tangent: new THREE.Vector3(),
      right: new THREE.Vector3(),
      yaw: 0,
      index: 0
    };
  }

  makeMinimapPoints(count) {
    const points = [];
    for (let i = 0; i <= count; i += 1) {
      points.push(this.curve.getPointAt(i / count));
    }
    return points;
  }

  /**
   * 在任意里程处采样位置、切线和右向量。
   * 返回值复用一个对象；调用方如需保存请自行 clone。
   */
  sampleAt(distance) {
    const s = clamp(distance, 0, this.length);
    const raw = s / this.step;
    const i0 = Math.min(Math.floor(raw), this.frames.length - 2);
    const i1 = Math.min(i0 + 1, this.frames.length - 1);
    const u = clamp(raw - i0, 0, 1);
    const a = this.frames[i0];
    const b = this.frames[i1];
    const out = this._sample;
    out.position.lerpVectors(a.position, b.position, u);
    out.tangent.lerpVectors(a.tangent, b.tangent, u).normalize();
    out.right.lerpVectors(a.right, b.right, u).normalize();
    out.yaw = Math.atan2(out.tangent.x, out.tangent.z);
    out.index = i0;
    return out;
  }

  pointAt(distance, lateral = 0, lift = 0, target = new THREE.Vector3()) {
    const f = this.sampleAt(distance);
    return target
      .copy(f.position)
      .addScaledVector(f.right, lateral)
      .addScaledVector(UP, lift);
  }

  yawAt(distance) {
    return this.sampleAt(distance).yaw;
  }

  /** 判断世界坐标离路心的横向距离，供调试及场景摆放使用。 */
  approximateLateral(position, distance) {
    const f = this.sampleAt(distance);
    return new THREE.Vector3().subVectors(position, f.position).dot(f.right);
  }
}

export function createTrack() {
  return new Track();
}
