import { displayForStagePoint } from './display-ground.js';

export const PET_PHYSICS_DEFAULTS = Object.freeze({
  dragThresholdPx: 6,
  holdPickupMs: 240,
  edgeSnapMarginPx: 64,
  // 提起单摆
  pendulumOmega: 11.5,
  pendulumDamping: 0.34,
  maxSwingDeg: 38,
  // 重力与缓慢下落
  gravityRise: 1150,       // 上升阶段重力 (px/s²)
  gravityFall: 360,        // 下落阶段轻盈重力 (px/s²)
  maxFallSpeed: 240,       // 缓慢下落终端速度上限 (px/s)
  fallDrag: 2.8,           // 下落空气阻尼
  airDragX: 1.6,           // 下落水平阻尼
  flutterAmp: 34,          // 缓慢下落左右轻飘振幅 (px/s)
  flutterFreq: 3.6,        // 飘荡角频率 (rad/s)
  wallBounce: 0.58,
  ceilingBounce: 0.28,
  maxThrowVx: 1850,
  maxThrowUpVy: 1650,
  // 缓冲着陆
  landingSeconds: 0.42,
  // 边缘探头
  peekTiltDeg: 25,
  peekHideFraction: 0.52,  // 身体藏在边缘外、露出约半个脑袋到肩部
  peekHoverRadiusPx: 96,
});

export const PEEK_MICRO_BEATS = Object.freeze([
  { id: 'curious-peek', face: 'confused', duration: [2.8, 4.0], depthDelta: 10, headRot: 6, headY: -2, gaze: [4.2, -0.8] },
  { id: 'wink-tease',   face: 'wink',     duration: [2.4, 3.4], depthDelta: 6,  headRot: -5, headY: 1.5, gaze: [2.5, -1.2] },
  { id: 'happy-beam',   face: 'happy',    duration: [2.6, 3.8], depthDelta: 8,  headRot: 4, headY: -3,  gaze: [3.0, -1.5] },
  { id: 'shy-tuck',     face: 'shy',      duration: [2.8, 4.2], depthDelta: -12, headRot: -7, headY: 2.5, gaze: [-2.5, 2.2] },
  { id: 'sleepy-nod',   face: 'sleepy',   duration: [3.2, 4.6], depthDelta: -4, headRot: 8, headY: 4,   gaze: [0, 3.0] },
  { id: 'thinking-spy', face: 'thinking', duration: [2.8, 4.2], depthDelta: 5,  headRot: -4, headY: -1,  gaze: [4.5, -2.5] },
  { id: 'smug-grin',    face: 'smug',     duration: [2.5, 3.6], depthDelta: 9,  headRot: -6, headY: -1.5, gaze: [3.8, 0.5] },
  { id: 'pout-peek',    face: 'pout',     duration: [2.6, 3.8], depthDelta: 2,  headRot: 5, headY: 1,   gaze: [-3.0, -0.5] },
]);

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = t => t * t * (3 - 2 * t);
const damp = (a, b, rate, dt) => mix(a, b, 1 - Math.exp(-rate * dt));

export function toStage(xf, x, y) {
  const dx = (x - xf.ax) * xf.kx, dy = (y - xf.ay) * xf.ky;
  const r = xf.rot * Math.PI / 180;
  return {
    x: xf.AX + dx * Math.cos(r) - dy * Math.sin(r),
    y: xf.AY + dx * Math.sin(r) + dy * Math.cos(r),
  };
}

// Both rig evaluators use the same logo-space offsets. Keep the fallback independent
// of the optional motion library, including when its dynamic import fails.
export function interactionPose(input, time, facing = 1) {
  const value = (key, limit, fallback = 0) => Number.isFinite(input[key]) ? clamp(input[key], -limit, limit) : fallback;
  const t = Number.isFinite(time) ? time : 0;
  const motion = value('motion', 1, 1);
  const direction = facing < 0 ? -1 : 1;
  const swing = value('swingAngle', 38) * direction;
  const lag = value('swingVel', 450) * direction;
  const shake = value('shakeIntensity', 1);
  const wave = Math.sin(t * 3.6) * motion;
  const spread = value('fallBlend', 1);
  switch (input.kind) {
    case 'held': {
      const kick = Math.sin(t * 12) * (7 * motion + 10 * shake);
      const flap = (10 * motion + 12 * shake);
      return {
        bodyRot: swing * .09, headRot: -swing * .12 + Math.sin(t * 16) * shake * 2,
        headY: -1.6, chestY: -1, legL: kick + 4, legR: -kick - 4,
        armLRot: 68 + flap * Math.sin(t * 14), armRRot: -68 - flap * Math.sin(t * 14 + 1.5),
        hairSway: clamp(-lag * .009 + swing * .05, -3.5, 3.5),
        skirtSway: clamp(-lag * .012 + swing * .08, -4, 4),
      };
    }
    case 'air': {
      const arms = mix(12, 56, spread) + wave * 5;
      return {
        bodyRot: wave * 1.4, headRot: -wave * 2.6, headY: -spread * 1.5,
        armLRot: arms, armRRot: -arms, legL: 6 + wave * 5, legR: -6 - wave * 5,
        hairSway: wave * 3, skirtSway: Math.cos(t * 3.6) * motion * 3,
        hairY: -5 * spread, skirtY: -2 * spread,
      };
    }
    case 'landing': {
      const k = value('landingK', 1);
      return {
        bodyScaleX: 1 + .055 * k, bodyScaleY: 1 - .09 * k, headY: k * 3,
        armLRot: 56 * spread, armRRot: -56 * spread, skirtSway: 3 * k, hairSway: -3 * k,
      };
    }
    case 'peek':
      return {
        headRot: value('microHeadRot', 14) * .55, headY: value('microHeadY', 8) * .6,
        gazeX: value('microGazeX', 5), gazeY: value('microGazeY', 4),
        hairSway: -wave * 1.6, armRRot: 18 + wave * 4, armLRot: 12,
      };
    default: return {};
  }
}

export function normalizePetGravity(value) {
  return Number.isFinite(value) ? Math.round(clamp(value, .4, 2.5) * 100) / 100 : 1;
}

export function createPetPhysics(options = {}) {
  const c = { ...PET_PHYSICS_DEFAULTS, ...options };
  let gravity = normalizePetGravity(options.gravityScale);
  let phase = 'none', age = 0, clock = 0;
  let x = 0, y = 0, vx = 0, vy = 0, facing = 1;
  let press = null, pointer = null, samples = [];
  let angle = 0, omega = 0, drive = 0, shake = 0, dizzy = false;
  let side, peekY, beat, beatTime, poke, hover, depth, tilt, nod, gazeX, gazeY;
  let lastPeek = null, exitFrom = null, exitTime = 0, fallBlend = 0, justLanded = false, releasedToBody = false;

  function bounds({ stage, areas, floorAt }, px = x, py = y) {
    const S = stage.S || 1;
    const area = displayForStagePoint(areas, px, py) ?? { x: 0, y: 0, width: stage.W, height: stage.H };
    const floor = floorAt?.(px, py) ?? (areas?.length ? area.y + area.height - 16 : stage.floorY ?? stage.H - 16);
    const inset = Math.min(area.width / 2, 156 * S + 8);
    return { S, area, floor, left: area.x + inset, right: area.x + area.width - inset,
      ceiling: Math.min(floor, area.y + 328 * S) };
  }

  function change(next) {
    phase = next;
    age = 0;
  }

  function time(point, ctx) {
    return point.t ?? ctx.now ?? clock;
  }

  // Recent pointer history in milliseconds. A pause before release cancels the throw.
  function sample(point, ctx) {
    const t = time(point, ctx);
    const prev = samples.at(-1);
    if (prev && t === prev.t) samples.pop();
    samples.push({ x: point.x, y: point.y, t });
    // Integrate segment speeds with recency and duration weights. Keep one
    // predecessor for a segment crossing the start of the 110 ms window.
    while (samples.length > 2 && samples[1].t <= t - 110) samples.shift();
    let dx = 0, dy = 0, total = 0, lastMove = -Infinity;
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1], b = samples[i];
      const duration = b.t - a.t;
      if (duration <= 0) continue;
      if (a.x !== b.x || a.y !== b.y) lastMove = b.t;
      const weight = Math.min(duration, 110 - (t - b.t)) * Math.exp((b.t - t) / 45);
      dx += (b.x - a.x) * weight / duration;
      dy += (b.y - a.y) * weight / duration;
      total += weight;
    }
    const factor = t - lastMove > 90 ? 0 : 1000 / Math.max(8, total);
    const speedX = clamp(dx * factor, -c.maxThrowVx, c.maxThrowVx);
    const speedY = clamp(dy * factor, -c.maxThrowUpVy, 480);
    if (phase === 'held') {
      // The suspension point transfers an angular impulse on acceleration.
      omega += (speedX - drive) * 0.14;
      shake = Math.max(shake, Math.min(1, (Math.abs(speedX - drive) + Math.abs(speedX) * .45) / 2050));
    }
    drive = vx = speedX;
    vy = speedY;
  }

  function pickUp() {
    change('held');
    exitFrom = null;
    angle = omega = shake = drive = fallBlend = 0;
    dizzy = false;
  }

  function pointerDown(point, ctx) {
    if (press || ctx.hit === false) return { handled: false, action: 'none' };
    pointer = point;
    press = { ...point, t: time(point, ctx), elapsed: 0 };
    samples = [];
    if (phase === 'none') facing = ctx.facing === -1 ? -1 : 1;
    const caught = phase === 'air' || phase === 'landing' || ctx.airborne;
    if (caught) pickUp();
    sample(point, ctx);
    return { handled: true, action: caught ? 'catch' : 'press' };
  }

  function pointerMove(point, ctx) {
    pointer = point;
    const startedDrag = !!press && phase !== 'held' &&
      (Math.hypot(point.x - press.x, point.y - press.y) > c.dragThresholdPx || time(point, ctx) - press.t >= c.holdPickupMs);
    if (startedDrag) pickUp();
    if (press) sample(point, ctx);
    return { handled: !!press || phase === 'peek', startedDrag, cursor: phase === 'held' ? 'grabbing' : 'grab' };
  }

  function locateHeld(ctx) {
    const { S, area, floor, ceiling } = bounds(ctx, pointer.x, pointer.y);
    x = clamp(pointer.x, area.x, area.x + area.width);
    y = clamp(pointer.y + 214 * S, ceiling, Math.max(ceiling, floor - 22 * S));
  }

  function pointerUp(point, ctx) {
    if (!press) return { handled: false, kind: 'none' };
    pointerMove(point, ctx);
    press = null;
    if (phase === 'peek') {
      poke = .84;
      return { handled: true, kind: 'peek-poke' };
    }
    if (phase !== 'held') return { handled: true, kind: 'click' };
    locateHeld(ctx);
    const { area, left, right, S } = bounds(ctx, point.x, point.y);
    const nearLeft = point.x <= area.x + c.edgeSnapMarginPx;
    const nearRight = point.x >= area.x + area.width - c.edgeSnapMarginPx;
    if ((nearLeft && vx < 450) || (nearRight && vx > -450)) {
      enterPeek({ ...ctx, side: nearLeft ? 'left' : 'right', x: point.x, y: point.y });
      return { handled: true, kind: 'peek' };
    }
    vx /= gravity ** .2;
    if (vy < 0) vy /= gravity ** .35;
    x = clamp(x, left, right);
    dizzy ||= shake > .85;
    // Rotate about the pickup point until the pendulum settles into flight.
    exitTime = 0;
    exitFrom = { AX: x, AY: y - 214 * S, ax: 128, ay: 42, kx: facing * S,
      ky: S, rot: angle * .72 * (ctx.reducedMotion ? .25 : 1) };
    change('air');
    return { handled: true, kind: Math.hypot(vx, vy) > 420 ? 'throw' : 'drop' };
  }

  function setBeat(id) {
    const index = PEEK_MICRO_BEATS.findIndex(item => item.id === id);
    if (phase !== 'peek' || index < 0) return false;
    beat = index;
    beatTime = 0;
    return true;
  }

  function launch({ power = 'normal' } = {}, ctx) {
    if (press) return false;
    if (phase === 'peek') exitPeek(ctx);
    const px = phase === 'none' ? ctx.x ?? ctx.stage.W / 2 : x;
    const py = phase === 'none' ? ctx.y ?? ctx.stage.floorY : y;
    const { left, right, ceiling, floor } = bounds(ctx, px, py);
    x = clamp(px, left, right);
    y = clamp(py ?? floor, ceiling, floor);
    facing = x > (left + right) / 2 ? -1 : 1;
    const speed = power === 'high' ? 1520 : power === 'soft' ? 650 : 1050;
    vx = facing * speed * .22 / gravity ** .2;
    vy = -speed / gravity ** .35;
    angle = omega = shake = drive = fallBlend = 0;
    dizzy = false;
    exitFrom = null;
    change('air');
    return true;
  }

  function enterPeek(ctx) {
    const px = ctx.x ?? (phase === 'none' ? ctx.stage.W / 2 : x);
    peekY = ctx.y ?? ctx.stage.H / 2;
    const { area } = bounds(ctx, px, peekY);
    side = ctx.side ?? (px < area.x + area.width / 2 ? 'left' : 'right');
    facing = side === 'left' ? 1 : -1;
    x = px;
    y = peekY;
    press = exitFrom = lastPeek = null;
    vx = vy = angle = omega = shake = fallBlend = 0;
    beat = beatTime = poke = hover = depth = tilt = nod = gazeX = gazeY = 0;
    change('peek');
  }

  function exitPeek(ctx) {
    if (phase !== 'peek') return;
    const { S, left, right, ceiling, floor } = bounds(ctx);
    exitFrom = lastPeek;
    exitTime = 0;
    x = facing > 0 ? left : right;
    y = clamp(y + 164 * S, ceiling, floor);
    vx = facing * 150;
    vy = 0;
    press = null;
    dizzy = false;
    change(y >= floor ? 'landing' : 'air');
  }

  function stepPeek(ctx, dt, motion, interaction) {
    const { area, S, floor } = bounds(ctx);
    const edge = side === 'left' ? area.x : area.x + area.width;
    // Pin the display selector just inside this work area, even on shared seams.
    x = edge + facing;
    y = clamp(peekY, area.y + 135 * S, floor - 18 * S);
    beatTime += dt;
    const [min, max] = PEEK_MICRO_BEATS[beat].duration;
    if (beatTime >= (min + max) / 2) {
      beatTime -= (min + max) / 2;
      beat = (beat + 1) % PEEK_MICRO_BEATS.length;
    }
    const cue = PEEK_MICRO_BEATS[beat];
    const dx = pointer ? (pointer.x - edge) * facing : Infinity;
    const dy = pointer ? pointer.y - y : Infinity;
    const close = Math.hypot(dx, dy) <= c.peekHoverRadiusPx;
    hover = damp(hover, close ? 1 : 0, 9, dt);
    poke = Math.max(0, poke - dt);
    const tuck = Math.sin(Math.PI * poke / .84);
    const wave = Math.sin(beatTime * (beat === 2 ? 6 : 2.6));
    depth = damp(depth, cue.depthDelta + hover * 10 - tuck * 17 + wave * 2, 8, dt);
    tilt = damp(tilt, cue.headRot + wave * 2 + tuck * 6, 7, dt);
    nod = damp(nod, cue.headY + wave * (beat === 4 ? 3 : 1.4), 9, dt);
    gazeX = damp(gazeX, close ? clamp((dx - 24 * S) / 10, -5, 5) : cue.gaze[0], 10, dt);
    gazeY = damp(gazeY, close ? clamp(dy / 12, -4, 4) : cue.gaze[1], 10, dt);
    const slide = smooth(Math.min(1, age / .4));
    const hidden = c.peekHideFraction * 256;
    // The rig's hair extends 113 logo units from centre, well beyond the
    // cheek. Lessen its scale and tuck the shoulders behind the edge.
    const reach = mix(-hidden, -13 + motion * depth * .45, slide);
    Object.assign(interaction, {
      peekSide: side, peekSlide: slide, microBeatId: cue.id, microHeadRot: tilt * motion,
      microHeadY: nod * motion, microGazeX: gazeX, microGazeY: gazeY, microDepth: reach,
      face: poke ? 'wink' : cue.face, hover: close, poked: poke > 0,
    });
    lastPeek = { AX: edge + facing * reach * S, AY: y + nod * motion * S, ax: 128, ay: 92,
      kx: facing * S * .72, ky: S * .72, rot: facing * (c.peekTiltDeg + tilt * motion) };
    return lastPeek;
  }

  function step(dt, ctx) {
    dt = Number.isFinite(dt) ? clamp(dt, .001, .05) : .001;
    clock += dt * 1000;
    justLanded = releasedToBody = false;
    if (press && phase !== 'held' && (press.elapsed += dt * 1000) >= c.holdPickupMs) pickUp();
    if (phase === 'none') {
      x = ctx.x ?? x;
      y = ctx.y ?? y;
      facing = ctx.facing ?? facing;
      return { phase, active: false, x, y, facing, vx: 0, vy: 0, interaction: null, justLanded, releasedToBody };
    }

    const motion = ctx.reducedMotion ? .25 : 1;
    age += dt;
    if (phase === 'held') locateHeld(ctx);
    const { S, area, left, right, floor, ceiling } = bounds(ctx);
    let rot = 0, lift = 0, landingK = 0, face;
    if (phase === 'held') {
      // Substeps keep the damped spring stable through slow WebGL frames.
      const n = Math.ceil(dt * 120), h = dt / n, w = c.pendulumOmega;
      for (let i = 0; i < n; i++) {
        const target = clamp(drive * .019, -24, 24);
        omega += ((target - angle) * w * w - 2 * c.pendulumDamping * w * omega) * h;
        angle = clamp(angle + omega * h, -c.maxSwingDeg, c.maxSwingDeg);
        if (Math.abs(angle) === c.maxSwingDeg) omega *= .3;
      }
      drive *= Math.exp(-dt * 9);
      shake = Math.max(shake * Math.exp(-dt), Math.min(1, Math.abs(angle) / c.maxSwingDeg));
      dizzy ||= shake > .85;
      face = shake > .82 ? 'scared' : age < .34 ? 'surprised' : shake > .35 ? 'flustered' : age > 3 ? 'pout' : 'worried';
      rot = angle * motion * .72;
    } else if (phase === 'air') {
      vx *= Math.exp(-c.airDragX * dt);
      const targetFall = c.maxFallSpeed * Math.sqrt(gravity);
      vy = vy < 0 ? Math.min(0, vy + c.gravityRise * gravity * dt)
        : Math.min(targetFall, damp(vy + c.gravityFall * gravity * dt, targetFall, c.fallDrag, dt));
      fallBlend = damp(fallBlend, vy < 0 ? 0 : 1, 6, dt);
      const sway = Math.sin(age * c.flutterFreq) * fallBlend * motion;
      x += (vx + sway * c.flutterAmp) * dt;
      y += vy * dt;
      if (x < left || x > right) {
        vx = (x < left ? 1 : -1) * Math.abs(vx) * c.wallBounce;
        x = clamp(x, left, right);
      }
      if (y < ceiling) {
        y = ceiling;
        vy = Math.min(targetFall, Math.abs(vy) * c.ceilingBounce);
      }
      angle *= Math.exp(-dt * 7);
      omega *= Math.exp(-dt * 8);
      rot = angle * motion * .72 + sway * 3.4;
      face = fallBlend > .25 ? 'happy' : 'surprised';
      if (y >= floor && vy >= 0) {
        change('landing');
        justLanded = true;
      }
    }
    if (phase === 'landing') {
      x = clamp(x, left, right);
      y = floor;
      vx = vy = 0;
      const k = Math.min(1, age / c.landingSeconds);
      landingK = Math.sin(k * Math.PI * 3) * (1 - k) ** 2 * motion;
      lift = Math.min(0, landingK * 26 * S);
      face = dizzy ? 'confused' : 'happy';
      fallBlend = Math.max(0, 1 - k * 3);
      if (k >= 1) {
        change('none');
        releasedToBody = true;
      }
    }

    const interaction = { kind: phase, face, swingAngle: angle * motion, swingVel: omega * motion,
      shakeIntensity: shake * motion, vy, fallBlend, landingK, motion, elapsed: age };
    const held = phase === 'held';
    const peek = phase === 'peek';
    const xf = peek ? stepPeek(ctx, dt, motion, interaction) : {
      AX: x, AY: y + lift - (held ? 214 * S : 0), ax: 128, ay: held ? 42 : 256,
      kx: facing * S, ky: S, rot,
    };
    if (exitFrom) {
      exitTime += dt;
      const fromPeek = exitFrom.ay === 92;
      const t = smooth(Math.min(1, exitTime / (fromPeek ? .36 : .15)));
      const foot = toStage(exitFrom, 128, 256);
      xf.AX += (foot.x - (fromPeek ? x : exitFrom.AX)) * (1 - t);
      xf.AY += (foot.y - (fromPeek ? y : exitFrom.AY + 214 * exitFrom.ky)) * (1 - t);
      xf.kx = mix(exitFrom.kx, xf.kx, t);
      xf.ky = mix(exitFrom.ky, xf.ky, t);
      xf.rot = mix(exitFrom.rot, rot, t);
      if (t === 1) exitFrom = null;
    }
    const head = toStage(xf, 128, 86);
    const r = Math.min((peek ? 64 : 105) * S, area.width / 2, area.height / 2);
    const hit = peek ? [{ x: clamp(head.x, area.x + r, area.x + area.width - r),
      y: clamp(head.y, area.y + r, area.y + area.height - r), r }] : [
      { ...head, r }, { ...toStage(xf, 128, 185), r: 76 * S },
    ];
    if (peek) {
      // Cover the visible eye even at the very edge of the larger head circle.
      const eye = toStage(xf, 146, 42);
      const small = r * .55;
      hit.push({ x: clamp(eye.x, area.x + small, area.x + area.width - small),
        y: clamp(eye.y, area.y + small, area.y + area.height - small), r: small });
    }
    const opacity = peek ? 0 : clamp(1 - (floor - y) / 420, .3, 1);
    const shadow = { visible: !peek, opacity, cx: x, cy: floor - 2, rx: 72 * S * opacity, ry: 10 * S * opacity + 1 };
    return { phase, active: phase !== 'none', x, y, vx, vy, facing, face: interaction.face, xf, shadow,
      hit, area, bubble: { x: head.x, y: head.y - 160 * S }, interaction, justLanded, releasedToBody };
  }

  function cancel() {
    change('none');
    press = pointer = exitFrom = lastPeek = null;
    angle = omega = vx = vy = shake = 0;
  }

  return {
    get gravity() { return gravity; },
    setGravity(value) { gravity = normalizePetGravity(value); },
    get phase() { return phase; },
    get active() { return phase !== 'none'; },
    get pressing() { return !!press; },
    pointerDown, pointerMove, pointerUp, pointerLeave() { if (!press) pointer = null; },
    launch, enterPeek, exitPeek, cancel, step, setBeat,
  };
}
