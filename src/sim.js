// 纯逻辑车辆模拟：不引用 three / DOM，便于命令行验证。
// 采用道路弧长 + 横向偏移的街机—物理折中模型，保留真实加减速、刹停和连续转向。

export const SIM_DEFAULTS = {
  maxSpeed: 31.5,
  accel: 8.6,
  brake: 19.5,
  coastDrag: 0.36,
  quadraticDrag: 0.0028,
  steerRate: 5.8,
  steerReturn: 7.8,
  lateralGrip: 3.35,
  maxLateral: 3.92,
  startDistance: 78
};

export function createRideState(startDistance = SIM_DEFAULTS.startDistance) {
  return {
    distance: startDistance,
    speed: 0,
    lateral: 0,
    steer: 0,
    throttle: 0,
    brake: 0,
    elapsed: 0,
    topSpeed: 0,
    boundaryTimer: 0,
    boundaryImpact: 0,
    started: false,
    wheelAngle: 0,
    lean: 0,
    odometer: 0
  };
}

export function stepRide(state, input, dt, params = {}) {
  const p = { ...SIM_DEFAULTS, ...params };
  const safeDt = Math.max(0, Math.min(dt, 0.05));
  const throttle = input.throttle ? 1 : 0;
  const brake = input.brake ? 1 : 0;
  // 赛道 right 指向世界 +X；摄像机始终朝赛道前方，因此世界 +X 在画面上是左侧。
  // 输入层用左/右直接决定屏幕方向：A → 世界 +X，D → 世界 -X。
  const steerInput = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  const previousDistance = state.distance;

  state.throttle = throttle;
  state.brake = brake;

  if (throttle || brake || Math.abs(state.speed) > 0.01) state.started = true;

  if (state.started) state.elapsed += safeDt;

  if (brake) {
    state.speed = Math.max(0, state.speed - p.brake * safeDt);
  } else if (throttle) {
    state.speed += p.accel * safeDt;
  }

  // 风阻与滚阻：不踩油门也会自然减速到零，而不是永动。
  if (!throttle) {
    const drag = p.coastDrag + p.quadraticDrag * state.speed * state.speed;
    state.speed = Math.max(0, state.speed - drag * safeDt);
  }

  state.speed = Math.max(0, Math.min(p.maxSpeed, state.speed));

  const steerTarget = steerInput;
  const steerLambda = steerInput === 0 ? p.steerReturn : p.steerRate;
  state.steer += (steerTarget - state.steer) * (1 - Math.exp(-steerLambda * safeDt));
  state.steer = Math.max(-1, Math.min(1, state.steer));

  if (state.speed > 0.02) {
    const grip = Math.min(1, state.speed / 5.5);
    state.lateral += state.steer * p.lateralGrip * grip * safeDt;
    state.distance += state.speed * safeDt;
    state.odometer += state.speed * safeDt;
    state.wheelAngle -= (state.speed / 0.3) * safeDt;
  }

  if (Math.abs(state.lateral) > p.maxLateral) {
    const side = Math.sign(state.lateral);
    state.lateral = side * p.maxLateral;
    state.speed = Math.max(0, state.speed - 2.6 * safeDt);
    state.boundaryTimer = 0.52;
    state.boundaryImpact = Math.max(state.boundaryImpact, Math.min(1, state.speed / 12));
  } else {
    state.boundaryTimer = Math.max(0, state.boundaryTimer - safeDt);
    state.boundaryImpact = Math.max(0, state.boundaryImpact - safeDt * 2.5);
  }

  // 速度越高，车把视觉转角越收，避免高速像原地打满。
  state.lean = state.steer * Math.min(1, state.speed / 9.5);
  state.topSpeed = Math.max(state.topSpeed, state.speed);
  return { previousDistance, distance: state.distance, speed: state.speed };
}

export function missDistance(state, finishDistance) {
  return Math.max(0, finishDistance - state.distance);
}

export function computeResult(state, finishDistance, timeLimit, coreCount, totalCores) {
  const finished = state.distance >= finishDistance;
  const timedOut = state.elapsed >= timeLimit && !finished;
  const remaining = Math.max(0, timeLimit - state.elapsed);
  const completion = Math.min(1, state.distance / finishDistance);
  const routeScore = Math.round(completion * 1800);
  const coreScore = coreCount * 420;
  const timeScore = finished ? Math.round(remaining * 34) : 0;
  const speedScore = Math.round(state.topSpeed * 3.6) * 4;
  const total = routeScore + coreScore + timeScore + speedScore;
  const allCores = coreCount >= totalCores;
  let grade = 'C';
  if (finished) {
    if (allCores && state.elapsed <= 58) grade = 'S';
    else if ((allCores && state.elapsed <= 74) || (coreCount >= 7 && state.elapsed <= 62)) grade = 'A';
    else grade = 'B';
  }
  return {
    finished,
    timedOut,
    grade,
    total,
    routeScore,
    coreScore,
    timeScore,
    speedScore,
    remaining,
    allCores,
    label: finished ? (allCores ? '满核送达' : '落日已送达') : '光轨中断'
  };
}

export function formatRank(grade) {
  return { S: 'S', A: 'A', B: 'B', C: 'C' }[grade] || 'C';
}
