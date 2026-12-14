import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTrack } from '../src/track.js';
import {
  createRideState, stepRide, computeResult, SIM_DEFAULTS
} from '../src/sim.js';
import { CONFIG } from '../src/config.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

const dt = 1 / 60;
const params = { maxLateral: CONFIG.rideHalfWidth, maxSpeed: CONFIG.maxSpeed };

test('赛道弧长、起终点与采样有效', () => {
  const track = createTrack();
  assert.ok(track.length > 1150 && track.length < 1350, `track length ${track.length}`);
  assert.ok(track.finishDistance > track.startDistance);
  assert.equal(track.frames[0].s, 0);
  assert.ok(Math.abs(track.frames[track.frames.length - 1].s - track.length) < 1e-6);
  const p = track.pointAt(track.length * 0.5, 2.5, 0.1);
  assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z));
  assert.ok(CONFIG.checkpoints.every((cp) => cp.distance > track.startDistance && cp.distance < track.finishDistance));
});

test('W 加速到速度上限，且里程增加', () => {
  const state = createRideState(SIM_DEFAULTS.startDistance);
  const start = state.distance;
  for (let i = 0; i < 300; i += 1) stepRide(state, { throttle: true }, dt, params);
  assert.ok(state.speed > 30.9, `speed ${state.speed}`);
  assert.ok(state.speed <= CONFIG.maxSpeed + 1e-9);
  assert.ok(state.distance > start + 100);
  assert.ok(state.elapsed > 4.9);
  assert.ok(state.started);
});

test('S 刹车至 0 且不倒车', () => {
  const state = createRideState();
  for (let i = 0; i < 120; i += 1) stepRide(state, { throttle: true }, dt, params);
  assert.ok(state.speed > 10);
  for (let i = 0; i < 300; i += 1) stepRide(state, { brake: true }, dt, params);
  assert.equal(state.speed, 0);
  for (let i = 0; i < 120; i += 1) stepRide(state, { brake: true }, dt, params);
  assert.equal(state.speed, 0);
  assert.ok(state.distance > 0);
});

test('松油门后自然滑行降速', () => {
  const state = createRideState();
  for (let i = 0; i < 150; i += 1) stepRide(state, { throttle: true }, dt, params);
  const before = state.speed;
  for (let i = 0; i < 120; i += 1) stepRide(state, {}, dt, params);
  assert.ok(state.speed < before, `${state.speed} < ${before}`);
  assert.ok(state.speed > 0);
});

test('A/D 连续转向，静止时横向不位移', () => {
  const state = createRideState();
  for (let i = 0; i < 120; i += 1) stepRide(state, { left: true }, dt, params);
  assert.equal(state.lateral, 0);
  for (let i = 0; i < 180; i += 1) stepRide(state, { throttle: true }, dt, params);
  const before = state.lateral;
  for (let i = 0; i < 90; i += 1) stepRide(state, { throttle: true, right: true }, dt, params);
  // 世界 +X 在跟车镜头里是左侧；D 必须让 lateral 变小、画面向右。
  assert.ok(state.lateral < before - 0.25, `D lateral ${state.lateral}`);
  const rightMax = state.lateral;
  for (let i = 0; i < 90; i += 1) stepRide(state, { throttle: true, left: true }, dt, params);
  assert.ok(state.lateral > rightMax + 0.25, `A lateral ${state.lateral}`);
});

test('W+D 屏幕向右、W+A 屏幕向左（真实投影）', () => {
  const track = createTrack();
  const start = track.startDistance;
  const frame = track.sampleAt(start);
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 100);
  const camPos = frame.position.clone().addScaledVector(frame.tangent, -5);
  camPos.y += 2.2;
  camera.position.copy(camPos);
  const look = frame.position.clone().addScaledVector(frame.tangent, 7);
  look.y += 1.2;
  camera.lookAt(look);
  camera.updateMatrixWorld();
  const screenRight = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  assert.ok(screenRight.dot(frame.right) < -0.9, `screenRight·trackRight=${screenRight.dot(frame.right)}`);

  const drive = (steer) => {
    const state = createRideState(start);
    for (let i = 0; i < 180; i += 1) stepRide(state, { throttle: true }, dt, params);
    for (let i = 0; i < 75; i += 1) stepRide(state, { throttle: true, [steer]: true }, dt, params);
    // 相机随当前里程旋转，和真实跟车镜头一致，避免用起点镜头投射中段位置。
    const current = track.sampleAt(state.distance);
    const followCamera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 100);
    followCamera.position.copy(current.position).addScaledVector(current.tangent, -5);
    followCamera.position.y += 2.2;
    const aim = current.position.clone().addScaledVector(current.tangent, 7);
    aim.y += 1.2;
    followCamera.lookAt(aim);
    followCamera.updateMatrixWorld();
    const p = current.position.clone()
      .addScaledVector(current.right, state.lateral);
    p.y += 1.15;
    p.project(followCamera);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(followCamera.quaternion);
    assert.ok(right.dot(current.right) < -0.9);
    return { lateral: state.lateral, screenX: p.x, dot: right.dot(current.right) };
  };
  const d = drive('right');
  const a = drive('left');
  assert.ok(d.lateral < 0, 'D should move toward world -X');
  assert.ok(a.lateral > 0, 'A should move toward world +X');
  assert.ok(d.screenX > 0.02, `D screenX ${d.screenX}`);
  assert.ok(a.screenX < -0.02, `A screenX ${a.screenX}`);
  assert.ok(d.screenX > a.screenX + 0.3);
});

test('道路边界硬限制与边界告警', () => {
  const state = createRideState();
  for (let i = 0; i < 300; i += 1) stepRide(state, { throttle: true, left: true }, dt, params);
  assert.ok(Math.abs(state.lateral) <= CONFIG.rideHalfWidth + 1e-9);
  assert.ok(state.boundaryTimer > 0);
  const atEdge = state.lateral;
  const beforeSpeed = state.speed;
  for (let i = 0; i < 60; i += 1) stepRide(state, { throttle: true, left: true }, dt, params);
  assert.ok(Math.abs(state.lateral - atEdge) < 1e-9);
  assert.ok(state.speed <= beforeSpeed + 0.01);
});

test('计分：满核心快速完赛为 S，超时为 C', () => {
  const state = createRideState();
  state.distance = 1200;
  state.elapsed = 46.5;
  state.topSpeed = 30.1;
  const success = computeResult(state, 1185, 100, 9, 9);
  assert.equal(success.finished, true);
  assert.equal(success.grade, 'S');
  assert.ok(success.total > 5000);

  const slow = createRideState();
  slow.distance = 600;
  slow.elapsed = 100;
  slow.topSpeed = 22;
  const fail = computeResult(slow, 1185, 100, 3, 9);
  assert.equal(fail.finished, false);
  assert.equal(fail.timedOut, true);
  assert.equal(fail.grade, 'C');
});
