import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CONFIG, VIEW_MODES } from './config.js';
import { createTrack } from './track.js';
import { createSky } from './sky.js';
import { createEnvironment } from './environment.js';
import { createRider } from './rider.js';
import { createDragon } from './dragon.js';
import { Effects } from './effects.js';
import { AudioEngine } from './audio.js';
import { createRideState, stepRide, computeResult } from './sim.js';
import { clamp, damp, formatClock, formatTime } from './utils.js';

const UP = new THREE.Vector3(0, 1, 0);
const RING_CIRCUMFERENCE = Math.PI * 2 * 42;

export class Game {
  constructor() {
    this.isTouch = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
    if (this.isTouch) document.body.classList.add('touch');
    const cores = navigator.hardwareConcurrency || 8;
    this.quality = this.isTouch ? 'medium' : cores <= 4 ? 'medium' : 'high';
    this.pixelRatio = Math.min(
      window.devicePixelRatio || 1,
      this.quality === 'high' ? 1.5 : this.quality === 'medium' ? 1.25 : 1.0
    );
    this.phase = 'idle';
    this.time = 0;
    this.lastTimestamp = 0;
    this.viewIndex = 0;
    this.ready = false;
    this.resultShown = false;
    this.coreCount = 0;
    this.lastBoundaryToast = -10;
    this.lastMinimap = -10;
    this.snapCamera = true;
    this.finalResult = null;
    this.camLook = new THREE.Vector3();
    this.playerPos = new THREE.Vector3();
    this.lookTarget = new THREE.Vector3();
    this.desiredCam = new THREE.Vector3();
    this.cameraQuat = new THREE.Quaternion();
    this.touchPointers = new Map();
    this.keys = new Set();
    this.muted = false;

    this.initRenderer();
    this.initScene();
    this.initUI();
    this.bindInput();
    this.resetRun();
    this.resize();
  }

  initRenderer() {
    const canvas = document.createElement('canvas');
    canvas.id = 'game-canvas';
    canvas.setAttribute('aria-label', '霓虹追风三维骑行场景');
    document.getElementById('stage').prepend(canvas);
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      depth: true,
      stencil: false,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.92;
    this.renderer.shadowMap.enabled = false;
    this.renderer.info.autoReset = true;
    this.renderer.domElement.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.showFatal('WebGL 上下文已丢失。请刷新页面重新进入新奥蕾莉亚。');
    });
  }

  initScene() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.08, 4200);
    this.camera.position.set(0, 2.8, -5);
    this.track = createTrack();
    this.sky = createSky(this.scene, this.renderer, this.quality);
    this.environment = createEnvironment(this.scene, this.renderer, this.track, this.quality);
    this.rider = createRider();
    this.scene.add(this.rider.root);
    this.dragon = createDragon(this.scene, this.track);
    this.effects = new Effects(this.scene, this.quality);
    this.audio = new AudioEngine();

    this.composer = new EffectComposer(this.renderer);
    this.composer.setPixelRatio(this.pixelRatio);
    this.renderPass = new RenderPass(this.scene, this.camera);
    // 夜景主要靠自发光与颜色对比，不再用强 bloom 铺满屏幕。
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      this.quality === 'high' ? 0.30 : 0.24,
      0.38,
      0.96
    );
    this.outputPass = new OutputPass();
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);
    this.composer.setSize(window.innerWidth, window.innerHeight);

    this.state = createRideState(this.track.startDistance);
    this.playerPos.copy(this.track.pointAt(this.track.startDistance, 0, 0.04));
  }

  initUI() {
    this.ui = {
      boot: document.getElementById('boot'),
      speedValue: document.getElementById('speedValue'),
      speedArc: document.getElementById('speedArc'),
      timer: document.getElementById('timerValue'),
      distance: document.getElementById('distanceValue'),
      cores: document.getElementById('coreCount'),
      battery: document.getElementById('batteryValue'),
      gear: document.getElementById('gearValue'),
      mode: document.getElementById('modeValue'),
      warn: document.getElementById('speedWarn'),
      progressFill: document.getElementById('progressFill'),
      progressText: document.getElementById('progressText'),
      mapProgress: document.getElementById('mapProgress'),
      minimap: document.getElementById('minimap'),
      toasts: document.getElementById('toasts'),
      startHint: document.getElementById('startHint'),
      banner: document.getElementById('banner'),
      bannerKicker: document.getElementById('bannerKicker'),
      bannerTitle: document.getElementById('bannerTitle'),
      bannerSub: document.getElementById('bannerSub'),
      result: document.getElementById('result'),
      resultKicker: document.getElementById('resultKicker'),
      resultTitle: document.getElementById('resultTitle'),
      resultSub: document.getElementById('resultSub'),
      resultGrade: document.getElementById('resultGrade'),
      resultTime: document.getElementById('resultTime'),
      resultSpeed: document.getElementById('resultSpeed'),
      resultCores: document.getElementById('resultCores'),
      resultScore: document.getElementById('resultScore'),
      resultNote: document.getElementById('resultNote'),
      btnView: document.getElementById('btnView'),
      btnReset: document.getElementById('btnReset'),
      btnSound: document.getElementById('btnSound'),
      btnAgain: document.getElementById('btnAgain'),
      btnResultView: document.getElementById('btnResultView'),
      fatal: document.getElementById('fatal'),
      fatalText: document.getElementById('fatalText')
    };
    if (this.isTouch) {
      this.ui.startHint.innerHTML = '<span><b>按住右下油门</b> 出发，在日落前送达</span>' +
        '<div class="keys"><span><b>‹ ›</b> 左下转向</span><span><b>刹</b> 减速</span><span><b>视角</b> 右上切换</span></div>';
    }
    this.mapCtx = this.ui.minimap.getContext('2d');
    this.buildMapProjection();
    this.buildCheckpointPips();
    this.ui.btnView.addEventListener('click', () => this.cycleView());
    this.ui.btnReset.addEventListener('click', () => this.resetRun());
    this.ui.btnSound.addEventListener('click', () => this.toggleSound());
    this.ui.btnAgain.addEventListener('click', () => this.resetRun());
    this.ui.btnResultView.addEventListener('click', () => this.cycleView());
    this.ui.startHint.addEventListener('click', () => this.ensureAudio());
  }

  buildMapProjection() {
    const pts = this.track.minimap;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    pts.forEach((p) => {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    });
    const size = 308;
    const padding = 31;
    const spanX = maxX - minX;
    const spanZ = maxZ - minZ;
    const scale = Math.min((size - padding * 2) / Math.max(spanX, 1), (size - padding * 2) / Math.max(spanZ, 1));
    this.mapProjection = {
      size,
      padding,
      minX,
      maxX,
      minZ,
      maxZ,
      scale,
      x: (x) => padding + (x - minX) * scale + (size - padding * 2 - spanX * scale) / 2,
      y: (z) => padding + (maxZ - z) * scale + (size - padding * 2 - spanZ * scale) / 2
    };
  }

  buildCheckpointPips() {
    const host = document.getElementById('checkpointPips');
    if (!host) return;
    host.innerHTML = '';
    CONFIG.checkpoints.forEach((cp) => {
      const t = clamp((cp.distance - this.track.startDistance) / this.track.rideLength, 0, 1);
      const pip = document.createElement('i');
      pip.style.left = `${t * 100}%`;
      host.appendChild(pip);
    });
  }

  bindInput() {
    const controlKeys = new Set([
      'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
      'KeyV', 'KeyR', 'KeyM', 'Space'
    ]);
    window.addEventListener('keydown', (event) => {
      if (!controlKeys.has(event.code)) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) event.preventDefault();
      if (event.repeat) return;
      if (event.code === 'KeyV') {
        this.cycleView();
        return;
      }
      if (event.code === 'KeyR') {
        this.resetRun();
        return;
      }
      if (event.code === 'KeyM') {
        this.toggleSound();
        return;
      }
      if (event.code === 'KeyW' || event.code === 'Space') this.ensureAudio();
      this.keys.add(event.code);
    }, { passive: false });
    window.addEventListener('keyup', (event) => {
      this.keys.delete(event.code);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.touchPointers.clear();
      this.refreshTouchActive();
    });
    document.addEventListener('visibilitychange', () => {
      this.lastTimestamp = 0;
      if (document.hidden) {
        this.keys.clear();
        this.touchPointers.clear();
        this.refreshTouchActive();
      }
    });

    document.querySelectorAll('.touch-btn[data-action]').forEach((button) => {
      const action = button.dataset.action;
      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.ensureAudio();
        button.setPointerCapture?.(event.pointerId);
        this.touchPointers.set(event.pointerId, { action, button });
        if (action === 'throttle' && this.phase === 'idle') this.beginRun();
        this.refreshTouchActive();
      }, { passive: false });
      const release = (event) => {
        const current = this.touchPointers.get(event.pointerId);
        if (!current) return;
        this.touchPointers.delete(event.pointerId);
        this.refreshTouchActive();
      };
      button.addEventListener('pointerup', release);
      button.addEventListener('pointercancel', release);
      button.addEventListener('pointerleave', (event) => {
        if (event.buttons === 0) release(event);
      });
      button.addEventListener('contextmenu', (event) => event.preventDefault());
    });
    window.addEventListener('pointerup', (event) => {
      if (this.touchPointers.has(event.pointerId)) {
        this.touchPointers.delete(event.pointerId);
        this.refreshTouchActive();
      }
    });
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 250));
    document.addEventListener('gesturestart', (event) => event.preventDefault());
  }

  refreshTouchActive() {
    const active = new Set();
    this.touchPointers.forEach((item) => active.add(item.action));
    document.querySelectorAll('.touch-btn[data-action]').forEach((button) => {
      button.classList.toggle('active', active.has(button.dataset.action));
    });
  }

  getInput() {
    const down = this.keys;
    const touch = { throttle: false, brake: false, left: false, right: false };
    this.touchPointers.forEach((item) => {
      touch[item.action] = true;
    });
    return {
      throttle: down.has('KeyW') || down.has('ArrowUp') || down.has('Space') || touch.throttle,
      brake: down.has('KeyS') || down.has('ArrowDown') || touch.brake,
      left: down.has('KeyA') || down.has('ArrowLeft') || touch.left,
      right: down.has('KeyD') || down.has('ArrowRight') || touch.right
    };
  }

  async ensureAudio() {
    try {
      await this.audio.start();
      this.audio.setMuted(this.muted);
    } catch (error) {
      // 浏览器禁止音频时，游戏本身仍然可玩。
      console.warn('audio unavailable', error);
    }
  }

  beginRun() {
    if (this.phase !== 'idle') return;
    this.phase = 'playing';
    this.ui.startHint.classList.add('is-hidden');
    this.showToast('发车 // 落日线', 'gold');
  }

  resetRun() {
    clearTimeout(this.bannerTimer);
    this.phase = 'idle';
    this.state = createRideState(this.track.startDistance);
    this.coreCount = 0;
    this.finalResult = null;
    this.resultShown = false;
    this.lastBoundaryToast = -10;
    this.lastMinimap = -10;
    this.dragonSignalShown = false;
    this.snapCamera = true;
    this.ui.result.classList.remove('show');
    this.ui.result.setAttribute('aria-hidden', 'true');
    this.ui.startHint.classList.remove('is-hidden');
    this.ui.toasts.innerHTML = '';
    this.ui.banner.classList.remove('show');
    this.environment.pickups.reset();
    this.effects.reset();
    this.dragon.reset(this.track.startDistance);
    this.keys.clear();
    this.touchPointers.clear();
    this.refreshTouchActive();
    this.updateHud(true);
    this.updatePlayerTransform(0);
    this.updateCamera(0.016, 0.016, true);
    this.audio.update(0, 0, 0);
  }

  cycleView() {
    this.viewIndex = (this.viewIndex + 1) % VIEW_MODES.length;
    this.ui.mode.textContent = VIEW_MODES[this.viewIndex].label;
    this.showToast(`视角 // ${VIEW_MODES[this.viewIndex].label}`);
  }

  toggleSound() {
    this.muted = !this.muted;
    if (!this.muted) this.ensureAudio();
    this.audio.setMuted(this.muted);
    this.ui.btnSound.classList.toggle('active', this.muted);
    this.ui.btnSound.innerHTML = `${this.muted ? '静' : '声'} <span class="key">M</span>`;
    this.showToast(this.muted ? '声场 // 已关闭' : '声场 // 已开启');
  }

  resize() {
    if (!this.renderer) return;
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height, false);
    if (this.composer) {
      this.composer.setPixelRatio(this.pixelRatio);
      this.composer.setSize(width, height);
    }
    this.updateHud(true);
  }

  update(dt, time) {
    const input = this.getInput();
    if (this.phase === 'idle' && (input.throttle || input.brake)) {
      if (input.throttle) this.beginRun();
    }
    if (this.phase === 'playing') {
      if (!this.state.started && input.throttle) {
        this.beginRun();
      }
      const previous = this.state.distance;
      stepRide(this.state, input, dt, {
        startDistance: this.track.startDistance,
        maxLateral: CONFIG.rideHalfWidth,
        maxSpeed: CONFIG.maxSpeed
      });
      this.checkCrossings(previous, this.state.distance);
      if (this.state.distance >= this.track.finishDistance) {
        this.finishRun(true);
      } else if (this.state.elapsed >= CONFIG.timeLimit) {
        this.finishRun(false);
      }
      if (this.state.boundaryTimer > 0 && time - this.lastBoundaryToast > 1.8) {
        this.lastBoundaryToast = time;
        this.showToast('边界 // 回正', 'hot');
      }
      if (this.state.boundaryImpact > 0.08 && time - (this.lastBoundaryToast || 0) < 0.2) {
        const p = this.playerPos.clone();
        p.y += 0.1;
        this.effects.burst(p, 0xffaa42, 5, 0.55);
      }
    } else if (this.phase === 'finished') {
      // 冲线后短暂滑行，不让画面骤停。
      this.state.speed = Math.max(0, this.state.speed - 6.5 * dt);
      this.state.distance += this.state.speed * dt;
    }

    this.time = time;
    this.updatePlayerTransform(dt);
    this.environment.update(dt, time, this.playerPos, this.state.distance);
    this.dragon.update(dt, time, this.state.distance);
    this.effects.update(dt, time, this.playerPos, this.state.speed);
    this.sky.update(this.camera, time);
    this.rider.update(dt, time, this.state.speed, this.state.steer, this.state.boundaryImpact);
    this.updateCamera(dt, time);
    this.updateHud(false);
    this.updateMinimap(time);
    this.audio.update(this.state.speed, input.throttle && this.phase === 'playing' ? 1 : 0, this.state.boundaryImpact);
    if (this.phase === 'finished' && this.resultShown === false && this.finalResult && time > this.resultShownAt) {
      this.showResult();
    }
  }

  updatePlayerTransform(dt) {
    const frame = this.track.sampleAt(this.state.distance);
    this.playerPos.copy(frame.position)
      .addScaledVector(frame.right, this.state.lateral);
    this.playerPos.y += 0.035;
    this.rider.root.position.copy(this.playerPos);
    const roadY = frame.position.y;
    const roadYaw = frame.yaw;
    const ahead = this.track.sampleAt(Math.min(this.track.length, this.state.distance + 3));
    const slope = (ahead.position.y - roadY) / 3;
    this.rider.root.rotation.set(
      -Math.atan(slope),
      roadYaw + this.state.steer * 0.14,
      this.state.boundaryImpact * 0.025
    );
    this.rider.root.visible = true;
  }

  updateCamera(dt, time, snap = false) {
    const view = VIEW_MODES[this.viewIndex];
    const frame = this.track.sampleAt(this.state.distance);
    const speedNorm = clamp(this.state.speed / CONFIG.maxSpeed, 0, 1);
    const yawQuat = this.cameraQuat.setFromAxisAngle(UP, frame.yaw);
    const lateral = this.state.lateral;
    const back = view.offset[2] + speedNorm * 0.14;
    const desired = this.desiredCam.set(view.offset[0], view.offset[1] + speedNorm * 0.12, back)
      .applyQuaternion(yawQuat)
      .add(this.playerPos);
    // 速度前馈抵消一阶平滑的稳态滞后：高速时镜头不会退到十米外。
    desired.addScaledVector(frame.tangent, this.state.speed * (view.lead ?? 0.1));
    const lookDist = view.look[2] + speedNorm * 1.8;
    const lookFrame = this.track.sampleAt(Math.min(this.track.length, this.state.distance + lookDist));
    const look = this.lookTarget.copy(lookFrame.position)
      .addScaledVector(lookFrame.right, view.look[0] * 0.35 + lateral * 0.18);
    look.y += view.look[1];
    // 冲线后镜头慢慢绕到侧后方，给结算画面留出呼吸。
    if (this.phase === 'finished') {
      const orbit = time * 0.17 + 0.6;
      desired.copy(this.playerPos).add(new THREE.Vector3(Math.sin(orbit) * 6.4, 3.3 + Math.sin(time * 0.3) * 0.3, Math.cos(orbit) * 6.4));
      look.copy(this.playerPos);
      look.y += 1.25;
    }
    if (snap || this.snapCamera) {
      this.camera.position.copy(desired);
      this.camLook.copy(look);
      this.snapCamera = false;
    } else {
      const cameraLambda = this.phase === 'finished' ? 2.2 : (view.follow ?? 8.5);
      this.camera.position.lerp(desired, 1 - Math.exp(-cameraLambda * dt));
      this.camLook.lerp(look, 1 - Math.exp(-7.4 * dt));
    }
    if (this.phase !== 'finished') {
      // 极轻的速度抖动，只让镜头有生命感，不做廉价噪点。
      const shake = speedNorm * speedNorm * 0.0032 + this.state.boundaryImpact * 0.010;
      this.camera.position.x += Math.sin(time * 22.3) * shake;
      this.camera.position.y += Math.sin(time * 27.7 + 1.3) * shake * 0.65;
    }
    this.camera.fov = damp(this.camera.fov, view.fov + speedNorm * 2.4, 3.2, dt);
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(this.camLook);
  }

  checkCrossings(previous, current) {
    const pickups = this.environment.pickups;
    pickups.objects.forEach((item) => {
      if (item.collected) return;
      if (current < item.distance || previous > item.distance + 2.4) return;
      if (Math.abs(this.state.lateral - item.lateral) <= 1.3) {
        if (pickups.collect(item)) {
          this.coreCount += 1;
          item.sprite.material.opacity = 0;
          const p = item.root.position.clone();
          this.effects.burst(p, 0xffc84d, 30, 1.05);
          this.effects.burst(p, 0x4bf8ff, 12, 0.7);
          this.audio.pickup(this.coreCount);
          this.showToast(`落日核心 ${this.coreCount}/${CONFIG.coreCount}`, 'gold');
          if (this.coreCount === CONFIG.coreCount) {
            this.showBanner('SIGNAL COMPLETE', '核心全数归仓', 'SUNSET CORE // 09 OF 09', 2.4);
          }
        }
      }
    });
    CONFIG.checkpoints.forEach((cp) => {
      if (previous < cp.distance && current >= cp.distance) {
        this.audio.checkpoint();
        this.showBanner(`SECTOR ${cp.index}`, cp.name, cp.sub, 2.8);
      }
    });
    if (!this.dragonSignalShown && current >= CONFIG.dragonAt) {
      this.dragonSignalShown = true;
      this.showToast('信号 07 // 数据龙已同频', 'hot');
    }
  }

  finishRun(success) {
    if (this.phase === 'finished') return;
    this.phase = 'finished';
    this.finalResult = computeResult(
      this.state,
      this.track.finishDistance,
      CONFIG.timeLimit,
      this.coreCount,
      CONFIG.coreCount
    );
    this.finalResult.finished = success;
    if (success) {
      this.finalResult.label = this.finalResult.allCores ? '满核送达' : '落日已送达';
      this.finalResult.grade = this.finalResult.grade === 'C' ? 'B' : this.finalResult.grade;
      this.audio.finish(true);
      this.effects.burst(this.playerPos.clone().setY(this.playerPos.y + 1.5), 0xffc548, 60, 1.5);
      this.effects.burst(this.playerPos.clone().setY(this.playerPos.y + 1.8), 0x47efff, 32, 1.2);
      this.showBanner('DELIVERY COMPLETE', '落日终端', '新奥蕾莉亚 // 夜行送达', 2.6);
    } else {
      this.finalResult.grade = 'C';
      this.audio.finish(false);
      this.showBanner('SIGNAL LOST', '光轨已断', 'SUNSET WINDOW CLOSED', 2.6);
    }
    this.finalResult.label = this.finalResult.label || (success ? '落日已送达' : '光轨中断');
    this.resultShownAt = this.time + 0.85;
    this.ui.startHint.classList.add('is-hidden');
    this.ui.result.setAttribute('aria-hidden', 'true');
  }

  showResult() {
    if (this.resultShown) return;
    this.resultShown = true;
    const r = this.finalResult;
    const success = r.finished;
    this.ui.resultKicker.textContent = success ? 'DELIVERY // COMPLETE' : 'SIGNAL // LOST';
    this.ui.resultTitle.textContent = success ? '落日已送达' : '光轨已断';
    this.ui.resultSub.textContent = success ? '新奥蕾莉亚 · 落日终端' : '新奥蕾莉亚 · 日落窗口已关闭';
    this.ui.resultGrade.textContent = r.grade;
    this.ui.resultTime.textContent = formatTime(this.state.elapsed);
    this.ui.resultSpeed.innerHTML = `${Math.round(this.state.topSpeed * 3.6)}<em> km/h</em>`;
    this.ui.resultCores.textContent = `${this.coreCount}/${CONFIG.coreCount}`;
    this.ui.resultScore.textContent = `${r.total}`;
    if (!success) {
      this.ui.resultNote.textContent = '超时未抵达。按 R / 再跑一次，沿花海与湿地高架冲向落日。';
    } else if (!r.allCores) {
      this.ui.resultNote.textContent = `已送达，但仍漏下 ${CONFIG.coreCount - this.coreCount} 枚落日核心。全数收集可冲击更高评级。`;
    } else {
      this.ui.resultNote.textContent = this.state.elapsed <= 58
        ? '九枚核心全数归仓。这是本夜最快的一次落日投递。'
        : '九枚核心全数归仓。数据龙已同频，落日线完整闭合。';
    }
    this.ui.result.classList.add('show');
    this.ui.result.setAttribute('aria-hidden', 'false');
    this.ui.btnAgain.focus({ preventScroll: true });
  }

  showToast(text, tone = '') {
    const el = document.createElement('div');
    el.className = `toast ${tone}`.trim();
    el.textContent = text;
    this.ui.toasts.appendChild(el);
    while (this.ui.toasts.children.length > 3) this.ui.toasts.firstElementChild.remove();
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(-4px)';
      el.style.transition = 'opacity .3s, transform .3s';
      setTimeout(() => el.remove(), 320);
    }, 2200);
  }

  showBanner(kicker, title, sub, duration = 2.4) {
    this.ui.bannerKicker.textContent = kicker;
    this.ui.bannerTitle.textContent = title;
    this.ui.bannerSub.textContent = sub;
    this.ui.banner.classList.remove('show');
    // 强制回流，让动画在连续检查点/拾取时重新触发。
    void this.ui.banner.offsetWidth;
    this.ui.banner.classList.add('show');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => this.ui.banner.classList.remove('show'), duration * 1000);
  }

  updateHud(force = false) {
    if (!this.ui) return;
    const kmh = Math.round(this.state.speed * 3.6);
    if (force || this.lastKmh !== kmh) {
      this.lastKmh = kmh;
      this.ui.speedValue.textContent = String(kmh);
      const ratio = clamp(kmh / 118, 0, 1);
      this.ui.speedArc.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - ratio));
    }
    const remaining = Math.max(0, CONFIG.timeLimit - this.state.elapsed);
    this.ui.timer.textContent = formatClock(remaining);
    this.ui.timer.classList.toggle('low', remaining <= 15 && this.phase !== 'idle');
    this.ui.cores.textContent = `${this.coreCount}/${CONFIG.coreCount}`;
    const left = Math.max(0, Math.ceil(this.track.finishDistance - this.state.distance));
    this.ui.distance.textContent = `${String(left).padStart(3, '0')}m`;
    const progress = clamp((this.state.distance - this.track.startDistance) / this.track.rideLength, 0, 1);
    this.ui.progressFill.style.width = `${(progress * 100).toFixed(1)}%`;
    this.ui.progressText.textContent = `${Math.round(progress * 100)}%`;
    this.ui.mapProgress.textContent = `${Math.round(progress * 100)}%`;
    this.ui.battery.textContent = `${Math.max(8, Math.round(92 - progress * 21 - this.coreCount * 0.4))}%`;
    this.ui.gear.textContent = this.state.speed < 0.2 ? 'N' : this.state.speed < 14 ? 'D1' : 'D2';
    this.ui.mode.textContent = VIEW_MODES[this.viewIndex].label;
    this.ui.warn.classList.toggle('show', this.state.boundaryTimer > 0);
    this.ui.speedValue.style.color = this.state.boundaryTimer > 0 ? '#ffc05a' : '';
  }

  updateMinimap(time) {
    if (time - this.lastMinimap < 0.08) return;
    this.lastMinimap = time;
    const ctx = this.mapCtx;
    const size = 308;
    const mp = this.mapProjection;
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = 'rgba(4,9,17,.64)';
    ctx.fillRect(0, 0, size, size);
    // 细网格
    ctx.strokeStyle = 'rgba(65,210,226,.08)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 6; i += 1) {
      ctx.beginPath();
      ctx.moveTo((size / 6) * i, 0);
      ctx.lineTo((size / 6) * i, size);
      ctx.moveTo(0, (size / 6) * i);
      ctx.lineTo(size, (size / 6) * i);
      ctx.stroke();
    }
    const pts = this.track.minimap;
    ctx.save();
    ctx.beginPath();
    pts.forEach((p, i) => {
      const x = mp.x(p.x);
      const y = mp.y(p.z);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = 'rgba(54,224,240,.12)';
    ctx.lineWidth = 12;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.strokeStyle = 'rgba(86,246,255,.82)';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.restore();

    // 检查点
    ctx.font = '600 16px Menlo, monospace';
    CONFIG.checkpoints.forEach((cp) => {
      const f = this.track.sampleAt(cp.distance);
      const x = mp.x(f.position.x);
      const y = mp.y(f.position.z);
      ctx.strokeStyle = 'rgba(255,196,72,.62)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.stroke();
    });
    // 落日核心
    this.environment.pickups.objects.forEach((item) => {
      const f = this.track.sampleAt(item.distance);
      const x = mp.x(f.position.x + f.right.x * item.lateral);
      const y = mp.y(f.position.z + f.right.z * item.lateral);
      ctx.fillStyle = item.collected ? 'rgba(255,205,95,.18)' : 'rgba(255,210,102,.95)';
      ctx.beginPath();
      ctx.arc(x, y, item.collected ? 2.4 : 3.5, 0, Math.PI * 2);
      ctx.fill();
    });
    // 终点
    const finish = this.track.sampleAt(this.track.finishDistance);
    const fx = mp.x(finish.position.x);
    const fy = mp.y(finish.position.z);
    ctx.strokeStyle = 'rgba(255,118,174,.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(fx - 7, fy - 7);
    ctx.lineTo(fx + 7, fy + 7);
    ctx.moveTo(fx + 7, fy - 7);
    ctx.lineTo(fx - 7, fy + 7);
    ctx.stroke();

    // 玩家
    const frame = this.track.sampleAt(this.state.distance);
    const px = mp.x(frame.position.x + frame.right.x * this.state.lateral);
    const py = mp.y(frame.position.z + frame.right.z * this.state.lateral);
    const ahead = this.track.sampleAt(Math.min(this.track.length, this.state.distance + 6));
    const ax = mp.x(ahead.position.x);
    const ay = mp.y(ahead.position.z);
    const angle = Math.atan2(ay - py, ax - px);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(angle);
    ctx.shadowColor = '#48f5ff';
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#eaffff';
    ctx.beginPath();
    ctx.moveTo(10, 0);
    ctx.lineTo(-6, 5.5);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-6, -5.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.shadowBlur = 0;
  }

  showFatal(message) {
    if (this.ui?.fatal) {
      this.ui.fatal.classList.remove('hidden');
      this.ui.fatal.querySelector('#fatalText').innerHTML = message;
    }
  }

  loop(timestamp) {
    try {
      if (!this.lastTimestamp) this.lastTimestamp = timestamp;
      let dt = (timestamp - this.lastTimestamp) / 1000;
      this.lastTimestamp = timestamp;
      if (!Number.isFinite(dt) || dt <= 0) dt = 0.016;
      dt = Math.min(dt, 0.05);
      this.time += dt;
      this.update(dt, this.time);
      this.composer.render();
      if (!this.ready) {
        this.ready = true;
        requestAnimationFrame(() => this.ui.boot.classList.add('is-gone'));
      }
    } catch (error) {
      console.error(error);
      this.renderer.setAnimationLoop(null);
      this.showFatal('实时场景遇到错误，游戏已暂停。<br>请刷新页面重试；如果问题重复出现，请查看浏览器控制台。');
    }
  }

  start() {
    this.renderer.setAnimationLoop((timestamp) => this.loop(timestamp));
  }
}
