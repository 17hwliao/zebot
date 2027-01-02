import {
  ZENBOT_EXPRESSION_IDS,
  ZENBOT_MOTION_IDS,
} from './zenbot-manifest.js';
import { sampleZenbotGait } from './zenbot-gait.js';
import { interactionPose } from '../pet-physics.js';

export const ZENBOT_GESTURES = ['nod', 'shake', 'spin', 'wave', 'bow', 'shiver', 'flap'];

// The generated keyframes already carry their hearts, tears, Z's and notes.
// Keeping the kit's matching particles would draw each symbol twice.
export const ZENBOT_PARTICLES = Object.freeze({
  heart: false,
  z: false,
  tear: false,
  note: false,
});

export function chooseZenbotMotion(frame = {}, { turn = false } = {}) {
  const gesture = frame?.gesture?.kind;
  if (ZENBOT_GESTURES.includes(gesture)) return gesture;

  const mode = typeof frame?.mode === 'string' ? frame.mode : 'idle';
  if (mode === 'wake') return 'stand';
  if (MODE_MOTIONS.has(mode)) return mode;
  if (mode === 'air') return 'jump';
  if (mode === 'crouch') {
    const jumpV = Number(frame?.jumpV);
    return Number.isFinite(jumpV) && jumpV >= 650 ? 'jump' : 'hop';
  }
  if (turn) return 'turn';
  return null;
}

const TAU = Math.PI * 2;
const MOTION_SCHEMA_VERSION = 1;

export const ZENBOT_RIG_MOTION_IDS = Object.freeze([...ZENBOT_MOTION_IDS]);

export const ZENBOT_RIG_DEFORMER_IDS = Object.freeze([
  'body',
  'chest',
  'head',
  'hair_back',
  'arm_l',
  'arm_r',
  'skirt',
  'leg_l',
  'leg_r',
  'sit_full',
]);

const ZENBOT_PART_IDS = Object.freeze([
  'hair_back', 'leg_l', 'leg_r', 'shoe_l', 'shoe_r',
  'skirt_back', 'torso', 'skirt_front',
  'jacket_front', 'badge', 'arm_l', 'arm_r', 'hand_l', 'hand_r',
  'face_base', 'hair_front', 'headphones', 'hair_ornament', 'sit_full',
]);

export const ZENBOT_RIG_GESTURE_IDS = Object.freeze([
  'nod',
  'shake',
  'spin',
  'wave',
  'bow',
  'shiver',
  'flap',
]);

const GESTURE_SET = new Set(ZENBOT_RIG_GESTURE_IDS);
const MODE_MOTIONS = new Set(['look', 'walk', 'run', 'sit', 'sleep', 'dizzy', 'dance']);
const EXPRESSION_SET = new Set(ZENBOT_EXPRESSION_IDS);

/**
 * Motion timing follows RIG_BASELINE.md. `segments` are in seconds and name the
 * wind-up, peak/hold, and tail portions of a one-shot motion. Loop motions keep
 * their manifest clip length for preview purposes but are evaluated continuously.
 */
export const ZENBOT_RIG_MOTION_SPECS = Object.freeze({
  stand: Object.freeze({
    seconds: 1.2,
    loop: false,
    gesture: false,
    segments: Object.freeze({ windup: [0, 0.18], peak: [0.18, 0.45], tail: [0.45, 1.2] }),
  }),
  jump: Object.freeze({
    seconds: 1.2,
    loop: false,
    gesture: false,
    segments: Object.freeze({ windup: [0, 0.16], peak: [0.16, 0.58], tail: [0.58, 1.2] }),
  }),
  hop: Object.freeze({
    seconds: 0.9,
    loop: false,
    gesture: false,
    segments: Object.freeze({ windup: [0, 0.12], peak: [0.12, 0.42], tail: [0.42, 0.9] }),
  }),
  look: Object.freeze({
    seconds: 2.7,
    loop: false,
    gesture: false,
    segments: Object.freeze({ windup: [0, 0.25], peak: [0.25, 1.8], tail: [1.8, 2.7] }),
  }),
  turn: Object.freeze({
    seconds: 0.4,
    loop: false,
    gesture: false,
    segments: Object.freeze({ windup: [0, 0.12], peak: [0.12, 0.3], tail: [0.3, 0.4] }),
  }),
  nod: Object.freeze({
    seconds: 0.8,
    loop: false,
    gesture: true,
    segments: Object.freeze({ windup: [0, 0.12], peak: [0.12, 0.62], tail: [0.62, 0.8] }),
  }),
  shake: Object.freeze({
    seconds: 0.8,
    loop: false,
    gesture: true,
    segments: Object.freeze({ windup: [0, 0.1], peak: [0.1, 0.64], tail: [0.64, 0.8] }),
  }),
  spin: Object.freeze({
    seconds: 0.8,
    loop: false,
    gesture: true,
    segments: Object.freeze({ windup: [0, 0.12], peak: [0.12, 0.64], tail: [0.64, 0.8] }),
  }),
  sit: Object.freeze({
    seconds: 0.8,
    loop: false,
    lasting: true,
    gesture: false,
    segments: Object.freeze({ windup: [0, 0.35], peak: [0.35, 0.6], tail: [0.6, null] }),
  }),
  sleep: Object.freeze({
    seconds: 0.8,
    loop: false,
    lasting: true,
    gesture: false,
    segments: Object.freeze({ windup: [0, 0.5], peak: [0.5, 2.0], tail: [2.0, null] }),
  }),
  dizzy: Object.freeze({
    seconds: 3.2,
    loop: false,
    gesture: false,
    segments: Object.freeze({ windup: [0, 0.25], peak: [0.25, 2.4], tail: [2.4, 3.2] }),
  }),
  walk: Object.freeze({
    seconds: 12,
    loop: true,
    gesture: false,
    cadence: 2.1,
    segments: Object.freeze({ windup: [0, 0.2], peak: [0.2, 0.8], tail: [0.8, 12] }),
  }),
  run: Object.freeze({
    seconds: 12,
    loop: true,
    gesture: false,
    cadence: 4.4,
    segments: Object.freeze({ windup: [0, 0.16], peak: [0.16, 0.52], tail: [0.52, 12] }),
  }),
  wave: Object.freeze({
    seconds: 1.7,
    loop: false,
    gesture: true,
    segments: Object.freeze({ windup: [0, 0.18], peak: [0.18, 1.2], tail: [1.2, 1.7] }),
  }),
  bow: Object.freeze({
    seconds: 1.7,
    loop: false,
    gesture: true,
    segments: Object.freeze({ windup: [0, 0.22], peak: [0.22, 0.8], tail: [0.8, 1.7] }),
  }),
  shiver: Object.freeze({
    seconds: 1.9,
    loop: false,
    gesture: true,
    segments: Object.freeze({ windup: [0, 0.16], peak: [0.16, 1.35], tail: [1.35, 1.9] }),
  }),
  flap: Object.freeze({
    seconds: 1.5,
    loop: false,
    gesture: true,
    segments: Object.freeze({ windup: [0, 0.16], peak: [0.16, 0.85], tail: [0.85, 1.5] }),
  }),
  dance: Object.freeze({
    seconds: 3.4,
    loop: false,
    gesture: false,
    cadence: 1.1,
    segments: Object.freeze({ windup: [0, 0.25], peak: [0.25, 2.8], tail: [2.8, 3.4] }),
  }),
});

export const ZENBOT_RIG_LIMITS = Object.freeze({
  gazeX: 5,
  gazeY: 4,
  hairSway: 3.5,
  skirtSway: 4,
  mouthUnits: 5.5,
  talkHzMin: 8,
  talkHzMax: 12,
  breathSeconds: 4.2,
  blinkPeriodSeconds: 3.8,
  blinkJitterSeconds: 1.4,
  blinkCloseSeconds: 0.13,
});

function finite(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function smoothstep(edge0, edge1, value) {
  if (edge1 <= edge0) return value < edge0 ? 0 : 1;
  const k = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return k * k * (3 - 2 * k);
}

function bell(value) {
  const k = clamp(value, 0, 1);
  return Math.sin(Math.PI * k) ** 2;
}

function wrap(value, period) {
  if (!(period > 0)) return 0;
  return ((value % period) + period) % period;
}

function clean(value) {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value * 1e6) / 1e6;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function state(a = 0, tx = 0, ty = 0, sx = 1, sy = 1) {
  return { a, tx, ty, sx, sy };
}

function copyState(value) {
  return state(value.a, value.tx, value.ty, value.sx, value.sy);
}

function pose() {
  const deformers = {};
  for (const id of ZENBOT_RIG_DEFORMER_IDS) deformers[id] = state();
  return {
    deformers,
    touched: new Set(),
    gaze: null,
    hints: {},
    alpha: {},
  };
}

function addDeformer(target, id, values = {}) {
  const item = target.deformers[id];
  item.a += values.a ?? 0;
  item.tx += values.tx ?? 0;
  item.ty += values.ty ?? 0;
  item.sx *= values.sx ?? 1;
  item.sy *= values.sy ?? 1;
  target.touched.add(id);
}

function scaledCopy(value, k) {
  return state(
    value.a * k,
    value.tx * k,
    value.ty * k,
    1 + (value.sx - 1) * k,
    1 + (value.sy - 1) * k,
  );
}

function mergedCopy(primary, secondary, secondaryWeight) {
  const under = scaledCopy(secondary, secondaryWeight);
  return state(
    primary.a + under.a,
    primary.tx + under.tx,
    primary.ty + under.ty,
    primary.sx * under.sx,
    primary.sy * under.sy,
  );
}

function mergePose(base, gesture) {
  const out = pose();
  for (const id of ZENBOT_RIG_DEFORMER_IDS) {
    const inBase = base.touched.has(id);
    const inGesture = gesture.touched.has(id);
    if (inGesture && inBase) {
      out.deformers[id] = mergedCopy(gesture.deformers[id], base.deformers[id], 0.15);
      out.touched.add(id);
    } else if (inGesture) {
      out.deformers[id] = copyState(gesture.deformers[id]);
      out.touched.add(id);
    } else if (inBase) {
      out.deformers[id] = copyState(base.deformers[id]);
      out.touched.add(id);
    }
  }
  if (gesture.gaze) out.gaze = { ...gesture.gaze };
  else if (base.gaze) out.gaze = { ...base.gaze };
  out.hints = { ...base.hints, ...gesture.hints };
  out.alpha = { ...base.alpha, ...gesture.alpha };
  out.z = gesture.z ?? base.z;
  out.tint = gesture.tint ?? base.tint;
  return out;
}

function normalizedFacing(value) {
  const facing = finite(value, 1);
  if (facing < 0) return -1;
  if (facing > 0) return 1;
  return 1;
}

function normalizeTime(time, frame) {
  const direct = Number(time);
  if (Number.isFinite(direct)) return Math.max(0, direct);
  const fromFrame = Number(frame?.t);
  return Number.isFinite(fromFrame) ? Math.max(0, fromFrame) : 0;
}

function specOf(id) {
  return ZENBOT_RIG_MOTION_SPECS[id] ?? null;
}

function resolveModeMotion(frame, options, mode) {
  if (mode === 'wake') return 'stand';
  if (MODE_MOTIONS.has(mode)) return mode;
  if (mode === 'crouch') {
    const jumpV = Number(frame?.jumpV);
    return Number.isFinite(jumpV) && jumpV >= 650 ? 'jump' : 'hop';
  }
  if (mode === 'air') return 'jump';
  if (mode === 'land') return 'jump';
  if (options.turn === true) return 'turn';
  if (
    options.previousFacing != null
    && frame?.facing != null
    && normalizedFacing(options.previousFacing) !== normalizedFacing(frame.facing)
  ) {
    return 'turn';
  }
  return null;
}

/**
 * Resolves the gesture and base layers without evaluating any curves.
 * Gestures always win as the active layer; the base mode is retained so a walk
 * or run can continue under a short wave, nod, bow, and so on.
 */
export function resolveZenbotRigMotion(frame = {}, options = {}) {
  const gestureKind = frame?.gesture?.kind;
  const explicit = typeof options.motion === 'string'
    ? options.motion
    : typeof frame?.motion === 'string'
      ? frame.motion
      : null;
  const mode = typeof frame?.mode === 'string' ? frame.mode : 'idle';

  let gestureId = GESTURE_SET.has(gestureKind) ? gestureKind : null;
  if (!gestureId && explicit && GESTURE_SET.has(explicit)) gestureId = explicit;

  let baseId = null;
  if (explicit && !GESTURE_SET.has(explicit) && specOf(explicit)) baseId = explicit;
  if (!baseId) baseId = resolveModeMotion(frame, options, mode);
  if (baseId && !specOf(baseId)) baseId = null;

  const id = gestureId ?? baseId;
  const spec = id ? specOf(id) : null;
  return {
    id,
    gestureId,
    baseId,
    layer: gestureId ? 'gesture' : baseId ? 'base' : 'idle',
    duration: spec?.seconds ?? null,
    loop: Boolean(spec?.loop),
  };
}

function elapsedFor(id, layer, frame, options, time) {
  const spec = specOf(id);
  if (!spec) return 0;
  const override = Number(options.motionT);
  if (Number.isFinite(override)) return Math.max(0, override);
  const frameTime = Number(frame?.motionT);
  if (Number.isFinite(frameTime)) return Math.max(0, frameTime);

  if (layer === 'gesture') {
    const k = Number(frame?.gesture?.k);
    if (Number.isFinite(k)) return clamp(k, 0, 1) * spec.seconds;
    const started = Number(options.gestureStartedAt);
    if (Number.isFinite(started)) return Math.max(0, time - started);
  }

  const modeT = Number(frame?.modeT);
  if (Number.isFinite(modeT)) {
    const local = Math.max(0, modeT);
    if (id === 'jump') {
      if (frame?.mode === 'air') {
        const jumpV = Number(frame?.jumpV);
        const liftAt = Number.isFinite(jumpV) && jumpV < 650 ? 0.12 : 0.16;
        return liftAt + local;
      }
      if (frame?.mode === 'land') return 0.58 + local;
    }
    return local;
  }
  const started = Number(options.motionStartedAt);
  if (Number.isFinite(started)) return Math.max(0, time - started);
  return 0;
}

function applyIdleBreath(target, time, options, context) {
  const manifestBreath = options.manifest?.timing?.breathSeconds;
  const seconds = Math.max(
    2,
    finite(options.breathSeconds, finite(manifestBreath, ZENBOT_RIG_LIMITS.breathSeconds))
      * (context.mode === 'sleep' ? 1.25 : 1),
  );
  const phase = finite(options.breathPhase, 0);
  const breath = Math.sin((TAU * time) / seconds + phase);
  const amplitude = context.mode === 'sleep' ? 0.75 : 1;

  addDeformer(target, 'body', { ty: 0.15 * breath * amplitude });
  addDeformer(target, 'chest', { ty: -0.6 * breath * amplitude, sy: 1 + 0.0025 * breath * amplitude });
  addDeformer(target, 'head', { ty: 0.2 * breath * amplitude, a: -0.15 * breath * amplitude });
  addDeformer(target, 'arm_l', { a: 0.25 * breath * amplitude });
  addDeformer(target, 'arm_r', { a: -0.25 * breath * amplitude });
  addDeformer(target, 'hair_back', { a: 0.2 * Math.sin((TAU * time) / (seconds * 1.15) - 0.4) });
  addDeformer(target, 'skirt', { a: 0.18 * Math.sin((TAU * time) / (seconds * 1.25) - 0.7) });
  return breath;
}

function applyStand(target, elapsed) {
  const p = clamp(elapsed / 1.2, 0, 1);
  const lift = smoothstep(0, 0.18, p) * (1 - smoothstep(0.45, 1.2, p));
  const stretch = bell(clamp((p - 0.15) / 0.38, 0, 1)) * (1 - smoothstep(0.75, 1, p));
  addDeformer(target, 'body', { ty: -2.1 * lift, sy: 1 + 0.025 * stretch });
  addDeformer(target, 'chest', { a: -1.4 * stretch, ty: -0.7 * lift });
  addDeformer(target, 'head', { a: 2.2 * stretch, ty: -0.35 * lift });
  addDeformer(target, 'arm_l', { a: 7 * lift });
  addDeformer(target, 'arm_r', { a: -7 * lift });
  addDeformer(target, 'skirt', { a: -1.2 * lift });
}

function applyJump(target, elapsed, hop = false) {
  const seconds = hop ? 0.9 : 1.2;
  const p = clamp(elapsed / seconds, 0, 1);
  const crouchEnd = hop ? 0.12 : 0.16;
  const airStart = crouchEnd;
  const airEnd = hop ? 0.42 : 0.58;
  const crouch = smoothstep(0, crouchEnd * 0.75, p) * (1 - smoothstep(airStart, airStart + 0.065, p));
  const air = Math.sin(Math.PI * clamp((p - airStart) / (airEnd - airStart), 0, 1));
  const land = bell(clamp((p - airEnd) / 0.2, 0, 1)) * (1 - smoothstep(0.82, 1, p));
  const height = hop ? 15 : 34;
  const armLift = hop ? 26 : 52;

  addDeformer(target, 'body', {
    ty: 4.2 * crouch - height * air + 3 * land,
    sy: 1 - (hop ? 0.09 : 0.14) * crouch - 0.08 * land + 0.03 * air,
    sx: 1 + 0.025 * land,
  });
  addDeformer(target, 'chest', { a: 1.5 * air, ty: -1.4 * air, sy: 1 + 0.025 * air });
  addDeformer(target, 'head', { a: -1.8 * air + 1.2 * land, ty: 0.8 * crouch });
  addDeformer(target, 'arm_l', { a: armLift * air - 5 * crouch });
  addDeformer(target, 'arm_r', { a: -armLift * air + 5 * crouch });
  addDeformer(target, 'hair_back', { a: -2.1 * air + 1.2 * land });
  addDeformer(target, 'skirt', { a: -1.7 * air + 1.8 * land });
  addDeformer(target, 'leg_l', { a: 9 * crouch - 5 * air, ty: -2.5 * air });
  addDeformer(target, 'leg_r', { a: -9 * crouch + 5 * air, ty: -(hop ? 4 : 6) * air });
}

function applyLook(target, elapsed) {
  const p = clamp(elapsed / 2.7, 0, 1);
  const turnIn = smoothstep(0, 0.25, p);
  const settle = smoothstep(1.8 / 2.7, 1, p);
  const hold = turnIn * (1 - settle);
  const side = -1 + 2 * smoothstep(.76, 1.06, elapsed) - .65 * smoothstep(1.68, 1.96, elapsed);
  const glance = hold * side;
  addDeformer(target, 'body', { a: .9 * glance, ty: -1.8 * hold * Math.abs(side) });
  addDeformer(target, 'chest', { a: 1.2 * glance, tx: 0.6 * glance });
  addDeformer(target, 'head', {
    a: 2.4 * glance,
    tx: 2.1 * glance,
    ty: elapsed > 1.8 && elapsed < 2.6 ? 0.7 : 0,
  });
  addDeformer(target, 'arm_l', { a: -2.2 * glance });
  addDeformer(target, 'arm_r', { a: 2.2 * glance });
  addDeformer(target, 'hair_back', { a: -1.2 * glance });
  addDeformer(target, 'skirt', { a: -0.8 * glance });
  target.gaze = {
    x: 5 * glance,
    y: elapsed > 1.8 && elapsed < 2.6 ? -3.8 : -0.8 * hold,
    weight: 0.9 * hold,
  };
}

// Shared timing curves keep the whole-image and articulated turns in phase.
export function turnPose(p) {
  const wind = bell(p / .22);
  const stride = bell((p - .22) / .52);
  const rebound = bell((p - .74) / .26) * (1 - .45 * smoothstep(.74, 1, p));
  return { wind, stride, rebound, sx: 1 - .52 * stride + .06 * rebound,
    ty: 1.8 * wind - 2.4 * stride + .8 * rebound, sy: 1 - .03 * wind,
    a: 1.6 * wind - 4 * stride + 2 * rebound, tx: -wind + 3 * stride - rebound };
}

function applyTurn(target, elapsed) {
  const p = clamp(elapsed / .4, 0, 1);
  const { wind, stride, rebound, ...body } = turnPose(p);
  const lead = bell((p - .14) / .52) - .25 * rebound;
  const trail = bell((p - .34) / .52) - .22 * rebound;
  addDeformer(target, 'body', body);
  addDeformer(target, 'chest', { a: 5 * stride - 2 * rebound, sx: 1 - .12 * stride, tx: 2 * stride });
  addDeformer(target, 'head', { a: 7 * lead - 2 * wind, tx: 5 * lead, ty: -1.2 * lead });
  for (const [side, sign] of [['l', 1], ['r', -1]]) {
    const step = bell((p - (sign > 0 ? .12 : .43)) / .41);
    addDeformer(target, 'arm_' + side, {
      a: sign * (17 * stride - 5 * wind) + 6 * trail, tx: sign * 3 * stride, ty: -2 * trail,
    });
    addDeformer(target, 'leg_' + side, {
      a: sign * (7 * stride + 4 * step), ty: -5 * step, tx: 2 * sign * step,
    });
  }
  addDeformer(target, 'hair_back', { a: 3.8 * trail, tx: -4 * trail });
  addDeformer(target, 'skirt', { a: 4 * trail, tx: -2 * trail });
  target.gaze = { x: 4 * lead, y: -stride, weight: Math.abs(lead) };
  target.hints.turn = stride;
}

function applyNod(target, elapsed) {
  const p = clamp(elapsed / 0.8, 0, 1);
  const ramp = smoothstep(0, 0.12, p) * (1 - smoothstep(0.62, 1, p));
  const q = clamp((p - 0.12) / 0.5, 0, 1);
  const dip = Math.abs(Math.sin(TAU * q)) * ramp;
  addDeformer(target, 'body', { ty: 0.8 * dip });
  addDeformer(target, 'chest', { a: 2.1 * dip, ty: 0.9 * dip });
  addDeformer(target, 'head', { a: 5.6 * dip - 1.2 * bell((p - .62) / .38), ty: 3.6 * dip });
  addDeformer(target, 'hair_back', { a: -1.6 * dip, ty: 1.1 * dip });
  addDeformer(target, 'arm_l', { a: 0.8 * dip });
  addDeformer(target, 'arm_r', { a: -0.8 * dip });
}

function applyShake(target, elapsed) {
  const p = clamp(elapsed / 0.8, 0, 1);
  const ramp = smoothstep(0, .12, p) * (1 - smoothstep(.8, 1, p));
  const wiggle = Math.sin(TAU * 2 * p) * ramp;
  const lag = Math.sin(TAU * 2 * (p - .055)) * ramp;
  addDeformer(target, 'body', { a: -.8 * wiggle });
  addDeformer(target, 'chest', { a: -1.5 * wiggle, tx: -1.1 * wiggle });
  addDeformer(target, 'head', { tx: 7.5 * wiggle, a: 9.5 * wiggle, sx: 1 - .12 * Math.abs(wiggle) });
  target.gaze = { x: 6 * wiggle, y: 0, weight: 1 };
  addDeformer(target, 'arm_l', { a: -2.2 * wiggle });
  addDeformer(target, 'arm_r', { a: -2.2 * wiggle });
  addDeformer(target, 'hair_back', { a: -3.8 * lag, tx: -5.2 * lag });
  addDeformer(target, 'skirt', { a: 2.7 * wiggle });
}

function signedWidth(x) {
  return (x < 0 ? -1 : 1) * clamp(Math.abs(x), .08, 4);
}

export function spinPose(p) {
  const u = smoothstep(.14, .82, p);
  const angle = TAU * u;
  const wind = bell(p / .14), land = bell((p - .82) / .18);
  const lift = Math.sin(Math.PI * u);
  return { u, angle, lift, sx: signedWidth(Math.cos(angle)),
    ty: 3.2 * wind - 10 * lift + 2 * land, sy: 1 - .06 * wind - .05 * land,
    a: 3 * Math.sin(angle) - 2 * wind + land };
}

function applySpin(target, elapsed) {
  const p = clamp(elapsed / .8, 0, 1);
  const { u, angle, lift, ...body } = spinPose(p);
  const sweep = Math.sin(angle);
  addDeformer(target, 'body', body);
  addDeformer(target, 'chest', { a: -2 * sweep });
  addDeformer(target, 'head', { a: 4 * sweep, tx: 3 * sweep });
  const arms = 36 * lift - 6 * bell(p / .14);
  addDeformer(target, 'arm_l', { a: arms + 5 * sweep });
  addDeformer(target, 'arm_r', { a: -arms + 5 * sweep });
  const tail = lift + .3 * bell((p - .82) / .18);
  addDeformer(target, 'hair_back', { a: 3.9 * Math.sin(angle - .65) * tail, tx: -5 * sweep, ty: -4 * tail });
  addDeformer(target, 'skirt', { a: -4 * Math.sin(angle - .8) * tail, sy: 1 - .06 * tail });
  if (body.sx < 0) {
    // Keep background silhouette layers behind the painted face/body so the
    // mirrored half of the 360° twirl swaps limb depth cleanly without occluding artwork.
    target.z = {
      arm_r: 52,
      hand_r: 56,
      arm_l: 48,
      hand_l: 51,
      leg_r: 21,
      shoe_r: 23,
      leg_l: 19,
      shoe_l: 20,
    };
    const shade = [0.84, 0.9, 0.99, 0.16 * Math.max(0, -Math.cos(angle))];
    target.tint = Object.fromEntries(ZENBOT_PART_IDS.map(id => [id, shade]));
  }
  target.hints.spin = u;
}

function lastingProgress(elapsed, seconds) {
  return clamp(elapsed / seconds, 0, 1);
}

const SIT_POSE = Object.freeze({
  bodyDrop: 36,
  legX: 0,
  legY: -36,
});

/**
 * Matches the whale figure's sit: the hips drop until they reach the floor and the
 * skirt is pulled down and spread wide so its hem pools on the ground. The gait layer
 * reparents the legs under the body, so lifting them by the same drop keeps the
 * shoes at their original floor contact while the torso settles. `plop` (0..1)
 * squashes the body on the way down.
 */
function setSittingLayers(target, context, weight) {
  target.hints.sitFull = weight;
  for (const id of context?.partIds ?? ZENBOT_PART_IDS) {
    target.alpha[id] = id === 'sit_full' ? weight : 1 - weight;
  }
}

function applySeatedBase(target, amount, plop = 0, context = null) {
  const k = clamp(amount, 0, 1);
  if (k <= 0) return;
  const sitIn = context?.mode === 'wake' ? 0 : smoothstep(0.45, 0.72, k);
  addDeformer(target, 'body', {
    ty: SIT_POSE.bodyDrop * k - 0.8 * plop,
    a: -0.6 * k,
    sx: 1 + 0.035 * plop,
    sy: 1 - 0.055 * plop,
  });
  addDeformer(target, 'chest', { a: 1 * k, ty: -0.6 * k });
  addDeformer(target, 'head', { a: 1.2 * k, ty: 0.5 * k });
  addDeformer(target, 'arm_l', { a: -34 * k, tx: 4 * k, ty: 1 * k });
  addDeformer(target, 'arm_r', { a: 34 * k, tx: -4 * k, ty: 1 * k });
  addDeformer(target, 'hair_back', { a: 1 * k });
  addDeformer(target, 'skirt', { a: -1.6 * k });
  addDeformer(target, 'leg_l', {
    tx: SIT_POSE.legX * k,
    ty: SIT_POSE.legY * k,
  });
  addDeformer(target, 'leg_r', {
    tx: -SIT_POSE.legX * k,
    ty: SIT_POSE.legY * k,
  });
  addDeformer(target, 'sit_full', {
    ty: -12 * (1 - k) - 0.8 * plop,
    sx: 1 + 0.035 * plop,
    sy: 1 - 0.055 * plop,
  });
  setSittingLayers(target, context, sitIn);
}

function applySit(target, elapsed, context) {
  const p = lastingProgress(elapsed, 0.8);
  const seat = smoothstep(0.08, 0.55, p);
  const plop = Math.sin(Math.PI * smoothstep(0.35, 0.92, p)) * (1 - smoothstep(0.92, 1, p));
  applySeatedBase(target, seat, 0.9 * plop, context);
  const breathe = Math.sin((TAU * elapsed) / 4.2);
  addDeformer(target, 'sit_full', {
    ty: 0.7 * breathe * seat,
    a: 0.25 * breathe * seat,
    sy: 1 + 0.004 * Math.max(0, breathe) * seat,
  });
}

function applySleep(target, elapsed, time) {
  const p = lastingProgress(elapsed, 0.8);
  const settle = smoothstep(0, 0.5, p);
  const breath = Math.sin((TAU * time) / 5.25);
  addDeformer(target, 'body', { ty: 8 * settle, sy: 1 + 0.005 * breath });
  addDeformer(target, 'chest', { a: 2.2 * settle, ty: 1.2 * settle - 0.45 * breath });
  addDeformer(target, 'head', { a: 3.8 * settle, ty: 2 * settle + 0.25 * breath });
  addDeformer(target, 'arm_l', { a: 8 * settle });
  addDeformer(target, 'arm_r', { a: -8 * settle });
  addDeformer(target, 'hair_back', { a: 2.2 * settle });
  addDeformer(target, 'skirt', { a: -2.5 * settle, ty: 1.8 * settle });
  addDeformer(target, 'leg_l', { a: 24 * settle, tx: 2 * settle, ty: -1.5 * settle });
  addDeformer(target, 'leg_r', { a: -24 * settle, tx: -2 * settle, ty: -1.5 * settle });
  target.hints.eyeClose = 0.85 * settle;
}

function applyDizzy(target, elapsed) {
  const p = clamp(elapsed / 3.2, 0, 1);
  const attack = smoothstep(0, 0.25, p);
  const release = 1 - smoothstep(2.4 / 3.2, 1, p);
  const amplitude = attack * release;
  const wobble = Math.sin(elapsed * 4.8);
  const cross = Math.cos(elapsed * 4.8);
  addDeformer(target, 'body', { a: 4.8 * wobble * amplitude, ty: 2 * amplitude * cross, tx: 1.2 * cross * amplitude });
  addDeformer(target, 'chest', { a: -3.7 * wobble * amplitude, tx: 1.5 * cross * amplitude });
  addDeformer(target, 'head', { a: -5.2 * wobble * amplitude, tx: 3.2 * cross * amplitude, ty: 1.2 * amplitude });
  addDeformer(target, 'arm_l', { a: 12 * amplitude + 2 * wobble * amplitude });
  addDeformer(target, 'arm_r', { a: -12 * amplitude - 2 * wobble * amplitude });
  addDeformer(target, 'hair_back', { a: 3 * wobble * amplitude, tx: 1.4 * cross * amplitude });
  addDeformer(target, 'skirt', { a: -3.4 * wobble * amplitude, tx: 1.1 * cross * amplitude });
  addDeformer(target, 'leg_l', { a: 3 * cross * amplitude });
  addDeformer(target, 'leg_r', { a: -3 * cross * amplitude });
  target.gaze = { x: 3.5 * wobble * amplitude, y: 2.3 * cross * amplitude, weight: amplitude };
}

function applyGait(target, elapsed, options, run) {
  const phaseOffset = finite(options.phase, 0);
  const cadence = specOf(run ? 'run' : 'walk').cadence;
  const phase = TAU * (Number.isFinite(options.gaitPhase) ? options.gaitPhase : phaseOffset + cadence * elapsed);
  const s = Math.sin(phase);
  const s2 = Math.sin(phase * 2);
  const lean = run ? 3 : 1;
  const entry = smoothstep(0, run ? 0.16 : 0.2, elapsed);
  const weight = clamp(finite(options.gaitWeight, 1), 0, 1) * entry;
  const feet = sampleZenbotGait(options.gaitFrame, phase, run, weight);
  const angles = feet.map(foot => -Math.atan2(foot.dx, 78 - foot.lift) * 180 / Math.PI);

  addDeformer(target, 'body', {
    a: lean * weight,
    tx: (run ? 0.8 : 0.4) * s2 * weight,
    ty: (run ? 2.4 : 1.2) * Math.abs(s) * weight,
  });
  // Counter-rotate the shoulders against the stride. Keep foot placement
  // and the kit's opposite arm swing locked to the same phase.
  const twist = (run ? 1.8 : .95) * Math.sin(phase - .25) * weight;
  addDeformer(target, 'chest', { a: (run ? 2.2 : .7) * weight + twist, tx: -.4 * s2 * weight });
  addDeformer(target, 'head', { a: -(run ? 4.2 : 1.5) * weight - .6 * twist,
    ty: (.4 * Math.abs(s) - (run ? .9 : .45) * s2) * weight });
  addDeformer(target, 'arm_l', { a: -angles[0] * 0.5 });
  addDeformer(target, 'arm_r', { a: -angles[1] * 0.5 });
  addDeformer(target, 'hair_back', { a: (run ? 3.1 : 2.2) * Math.sin(phase - 0.55) * weight });
  addDeformer(target, 'skirt', { a: (run ? 3.8 : 2.8) * Math.sin(phase - 0.7) * weight });
  addDeformer(target, 'leg_l', { a: angles[0], ty: -feet[0].lift });
  addDeformer(target, 'leg_r', { a: angles[1], ty: -feet[1].lift });

  return {
    phase: wrap(phase / TAU, 1),
    phaseRadians: wrap(phase, TAU),
    cadence,
    step: Math.sin(phase) >= 0 ? 0 : 1,
    weight,
  };
}

function applyDance(target, elapsed, options) {
  const p = clamp(elapsed / 3.4, 0, 1);
  const amplitude = smoothstep(0, .08, p) * (1 - smoothstep(.92, 1, p));
  // Overlapping accents keep a supporting foot while shifting weight.
  const right = bell(p / .34);
  const dip = bell((p - .22) / .31);
  const left = bell((p - .45) / .34);
  const jump = bell((p - .71) / .26);
  const land = bell((p - .92) / .08);
  const side = right - left;
  const beat = 4 * p + finite(options.phase, 0);
  const swing = Math.sin(TAU * beat) * amplitude;
  addDeformer(target, 'body', { a: 4 * side, tx: 5 * side, ty: 6 * dip - 13 * jump + 3 * land,
    sy: 1 - .055 * dip + .03 * jump - .035 * land });
  addDeformer(target, 'chest', { a: -6 * side + 2 * swing, tx: 1.4 * side });
  addDeformer(target, 'head', { a: 5 * side + 7 * dip - 3 * jump, ty: 2 * dip - jump });
  addDeformer(target, 'arm_l', { a: 112 * left - 16 * right + 24 * dip + 103 * jump, tx: 3 * right });
  addDeformer(target, 'arm_r', { a: -112 * right + 16 * left - 24 * dip - 103 * jump, tx: -3 * left });
  addDeformer(target, 'leg_l', { a: 15 * left + 5 * dip + 12 * jump, ty: -4 * left - 3 * jump });
  addDeformer(target, 'leg_r', { a: -15 * right - 5 * dip - 12 * jump, ty: -4 * right - 3 * jump });
  addDeformer(target, 'hair_back', { ty: swing - 3 * jump, a: -3 * side + swing });
  addDeformer(target, 'skirt', { ty: -2 * jump, a: 3 * side - 1.2 * swing });
  return { phase: wrap(beat, 1), phaseRadians: wrap(beat, 1) * TAU, cadence: 4 / 3.4, step: side >= 0 ? 0 : 1 };
}

function applyWave(target, elapsed) {
  const raise = smoothstep(0, 0.18, elapsed) * (1 - smoothstep(1.2, 1.7, elapsed));
  const wave = Math.sin((elapsed - 0.18) * TAU * 2.35) * raise;
  addDeformer(target, 'body', { a: 2.4 * raise + wave, ty: -1.4 * raise, tx: 1.3 * wave });
  addDeformer(target, 'chest', { a: -1.1 * raise, tx: 0.8 * raise });
  addDeformer(target, 'head', { a: 2.4 * raise, tx: 1.8 * raise });
  addDeformer(target, 'arm_r', { a: -112 * raise + 12 * wave, tx: 2.5 * raise });
  addDeformer(target, 'arm_l', { a: 2 * raise });
  addDeformer(target, 'hair_back', { a: -1.8 * raise });
  addDeformer(target, 'skirt', { a: 1.4 * raise });
}

function applyBow(target, elapsed) {
  const bend = smoothstep(0, .32, elapsed) * (1 - smoothstep(.94, 1.65, elapsed));
  target.gaze = { x: 0, y: -3, weight: bell((elapsed - 1.2) / .5) };
  addDeformer(target, 'body', { a: 5 * bend, ty: 0.8 * bend });
  addDeformer(target, 'chest', { a: 21 * bend });
  addDeformer(target, 'head', { a: 8 * bend, ty: 1.5 * bend });
  addDeformer(target, 'arm_l', { a: 7 * bend });
  addDeformer(target, 'arm_r', { a: -7 * bend });
  addDeformer(target, 'hair_back', { a: 3.4 * bend });
  addDeformer(target, 'skirt', { a: -2.3 * bend });
}

function applyShiver(target, elapsed) {
  const amplitude = smoothstep(0, 0.16, elapsed) * (1 - smoothstep(1.35, 1.9, elapsed));
  const vibration = Math.sin(elapsed * 64);
  const counter = Math.sin(elapsed * 57 + 0.9);
  addDeformer(target, 'body', { tx: 1.1 * vibration * amplitude });
  addDeformer(target, 'chest', { a: 1.8 * vibration * amplitude, tx: 0.7 * counter * amplitude });
  addDeformer(target, 'head', { a: 2.4 * vibration * amplitude, ty: .9 * amplitude, tx: 1.4 * counter * amplitude });
  addDeformer(target, 'arm_l', { a: 7 * amplitude + 2.2 * counter * amplitude });
  addDeformer(target, 'arm_r', { a: -7 * amplitude - 2.2 * counter * amplitude });
  addDeformer(target, 'hair_back', { a: 2.1 * counter * amplitude });
  addDeformer(target, 'skirt', { a: -2.4 * vibration * amplitude });
  addDeformer(target, 'leg_l', { a: -1.6 * counter * amplitude });
  addDeformer(target, 'leg_r', { a: 1.6 * counter * amplitude });
}

function applyFlap(target, elapsed) {
  const p = clamp(elapsed / 1.5, 0, 1);
  const crouch = smoothstep(0, 0.16, p) * (1 - smoothstep(0.16, 0.23, p));
  const air = Math.sin(Math.PI * clamp((p - 0.16) / 0.69, 0, 1));
  const settle = bell(clamp((p - 0.85) / 0.25, 0, 1)) * (1 - smoothstep(0.92, 1, p));
  const flutter = Math.sin(elapsed * TAU * 4.5);
  const kick = Math.sin(elapsed * TAU * 3) * air;
  const wing = (68 + 43 * flutter) * air;
  addDeformer(target, 'body', { ty: 4 * crouch - (26 + 1.5 * flutter) * air + 2 * settle,
    sy: 1 - .1 * crouch - .06 * settle + .02 * air });
  addDeformer(target, 'chest', { a: 1.8 * air - 2 * kick, ty: -.8 * air });
  addDeformer(target, 'head', { a: -2.2 * air + 3 * kick, ty: (.7 + 1.6 * flutter) * air });
  addDeformer(target, 'arm_l', { a: wing + 4 * kick });
  addDeformer(target, 'arm_r', { a: -wing + 4 * kick });
  addDeformer(target, 'hair_back', { a: -2.4 * air + 1.2 * kick, ty: -3 * air });
  addDeformer(target, 'skirt', { a: (2.6 + flutter) * air, ty: -2 * air });
  addDeformer(target, 'leg_l', { a: 7 * crouch - 4 * air + 14 * kick, ty: -7 * Math.max(0, kick) });
  addDeformer(target, 'leg_r', { a: -7 * crouch + 4 * air + 14 * kick, ty: -7 * Math.max(0, -kick) });
}

function applyMotion(target, id, elapsed, time, options, context) {
  switch (id) {
    case 'stand': applyStand(target, elapsed); break;
    case 'jump': applyJump(target, elapsed, false); break;
    case 'hop': applyJump(target, elapsed, true); break;
    case 'look': applyLook(target, elapsed); break;
    case 'turn': applyTurn(target, elapsed); break;
    case 'nod': applyNod(target, elapsed); break;
    case 'shake': applyShake(target, elapsed); break;
    case 'spin': applySpin(target, elapsed); break;
    case 'sit': applySit(target, elapsed, context); break;
    case 'sleep': applySleep(target, elapsed, time); break;
    case 'dizzy': applyDizzy(target, elapsed); break;
    case 'walk':
      context.gait = applyGait(target, elapsed, options, false);
      break;
    case 'run':
      context.gait = applyGait(target, elapsed, options, true);
      break;
    case 'wave': applyWave(target, elapsed); break;
    case 'bow': applyBow(target, elapsed); break;
    case 'shiver': applyShiver(target, elapsed); break;
    case 'flap': applyFlap(target, elapsed); break;
    case 'dance':
      context.gait = applyDance(target, elapsed, options);
      break;
    default: break;
  }
}

function hash01(value, seed) {
  let x = (Math.imul(value | 0, 0x9e3779b1) ^ Math.imul((seed | 0) + 0x7f4a7c15, 0x85ebca6b)) | 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d);
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

function blinkFromSchedule(time, options) {
  const period = Math.max(0.6, finite(options.period, ZENBOT_RIG_LIMITS.blinkPeriodSeconds));
  const jitter = clamp(finite(options.jitter, ZENBOT_RIG_LIMITS.blinkJitterSeconds), 0, period - 0.2);
  const manifestCloseSeconds = finite(options.manifest?.timing?.blinkCloseMs, 0) / 1000;
  const requestedClose = options.closeSeconds ?? options.blinkCloseSeconds;
  const explicitClose = Number.isFinite(Number(requestedClose))
    ? clamp(Number(requestedClose), 0.04, 0.6)
    : null;
  const manifestClose = manifestCloseSeconds > 0
    ? clamp(manifestCloseSeconds, 0.04, 0.6)
    : null;
  const seed = finite(options.seed, 1);
  const cycle = Math.floor(time / period);
  let amount = 0;
  for (let index = cycle - 1; index <= cycle + 1; index += 1) {
    if (index < 0) continue;
    const start = index * period + hash01(index, seed) * jitter;
    const duration = explicitClose ?? manifestClose
      ?? 0.11 + hash01(index, seed ^ 0x5bd1e995) * 0.05;
    const q = (time - start) / duration;
    if (q >= 0 && q <= 1) amount = Math.max(amount, Math.sin(Math.PI * q));
  }
  return clamp(amount, 0, 1);
}

function blinkAmount(frame, time, options) {
  const frameClose = Number(frame?.eyeClose);
  if (Number.isFinite(frameClose)) return clamp(frameClose, 0, 1);
  const frameBlink = Number(frame?.blink);
  if (Number.isFinite(frameBlink)) return clamp(frameBlink, 0, 1);

  const option = options.blink;
  if (option === false || option === null) return 0;
  if (typeof option === 'number') return clamp(option, 0, 1);
  if (typeof option === 'function') return clamp(finite(option(time, options), 0), 0, 1);
  if (option && typeof option === 'object') {
    if (option.enabled === false) return 0;
    if (option.at != null) {
      if (typeof option.at === 'function') return clamp(finite(option.at(time, options), 0), 0, 1);
      return clamp(finite(option.at, 0), 0, 1);
    }
    const value = option.value ?? option.amount ?? option.close;
    if (value != null) return clamp(finite(value, 0), 0, 1);
    return blinkFromSchedule(time, { ...options, ...option });
  }
  return blinkFromSchedule(time, options);
}

function resolveExpressionFace(frame, options) {
  const name = frame?.explicitExpression || frame?.face || options.face || 'neutral';
  const aliasSource = options.expressionAliases ?? options.manifest?.expressionAliases;
  const aliases = aliasSource && typeof aliasSource === 'object'
    ? aliasSource
    : {};
  const resolved = typeof aliases[name] === 'string' ? aliases[name] : name;
  return EXPRESSION_SET.has(resolved) ? resolved : 'neutral';
}

function baseGaze(frame, options) {
  let x = 0;
  let y = 0;
  const look = frame?.look;
  if (Array.isArray(look)) {
    x = finite(look[0], 0);
    y = finite(look[1], 0);
  } else if (look && typeof look === 'object') {
    x = finite(look.x, 0);
    y = finite(look.y, 0);
  }
  const gaze = options.gaze;
  if (Array.isArray(gaze)) {
    x = finite(gaze[0], x);
    y = finite(gaze[1], y);
  } else if (gaze && typeof gaze === 'object') {
    x = finite(gaze.x, x);
    y = finite(gaze.y, y);
  }
  return {
    x: clamp(x, -ZENBOT_RIG_LIMITS.gazeX, ZENBOT_RIG_LIMITS.gazeX),
    y: clamp(y, -ZENBOT_RIG_LIMITS.gazeY, ZENBOT_RIG_LIMITS.gazeY),
  };
}

function talkParams(frame, time, options) {
  const talk = clamp(
    finite(frame?.talk, finite(options.talk, 0)),
    0,
    1,
  );
  const hz = clamp(
    finite(options.talkHz, 9.5),
    ZENBOT_RIG_LIMITS.talkHzMin,
    ZENBOT_RIG_LIMITS.talkHzMax,
  );
  const carrier = 0.5 + 0.5 * Math.sin(TAU * hz * time + 0.65 * Math.sin(TAU * 2.3 * time));
  const open = talk * (0.18 + 0.82 * Math.pow(carrier, 0.72));
  return {
    open: clamp(open, 0, 1),
    openUnits: clamp(open * ZENBOT_RIG_LIMITS.mouthUnits, 0, ZENBOT_RIG_LIMITS.mouthUnits),
    width: 42 + open * 8,
    height: open * ZENBOT_RIG_LIMITS.mouthUnits,
    rate: hz,
    shape: open > 0.04 ? 'talk' : 'closed',
    talk,
  };
}

function applySecondary(target, frame, options, context) {
  const velocity = finite(options.velocityX, 0);
  const facing = normalizedFacing(frame?.facing);
  const bodySwing = finite(frame?.swing, 0);
  const velocitySway = clamp(-velocity * 0.012 * facing, -3, 3);
  const carriedSway = clamp(bodySwing * 0.085, -3.2, 3.2);
  const danceSway = context.motionId === 'dance'
    ? clamp(target.deformers.skirt.a * 0.28, -1.2, 1.2)
    : 0;
  const hair = target.deformers.hair_back.a + velocitySway * 0.5 + carriedSway + danceSway;
  const skirt = target.deformers.skirt.a + velocitySway + carriedSway * 0.8 + danceSway;
  target.deformers.hair_back.a = clamp(hair, -ZENBOT_RIG_LIMITS.hairSway, ZENBOT_RIG_LIMITS.hairSway);
  target.deformers.skirt.a = clamp(skirt, -ZENBOT_RIG_LIMITS.skirtSway, ZENBOT_RIG_LIMITS.skirtSway);
}

function applySeatedContinuity(target, frame, options, context, time) {
  const sit = clamp(finite(frame?.sit, finite(options.sitK, 0)), 0, 1);
  if (sit <= 0) return;
  if (['sit', 'sleep'].includes(context.baseId) || ['sit', 'sleep'].includes(context.motionId)) return;
  applySeatedBase(target, sit, 0, context);
  const breathe = Math.sin((TAU * time) / 4.2) * sit;
  addDeformer(target, 'sit_full', { ty: 0.7 * breathe, sy: 1 + 0.004 * Math.max(0, breathe) });
}

function finalizeDeformers(target, spinning) {
  const result = {};
  for (const id of ZENBOT_RIG_DEFORMER_IDS) {
    const item = target.deformers[id];
    result[id] = {
      a: clean(item.a),
      tx: clean(item.tx),
      ty: clean(item.ty),
      sx: clean(spinning && (id === 'body' || id === 'sit_full') ? signedWidth(item.sx) : clamp(item.sx, .05, 4)),
      sy: clean(clamp(item.sy, 0.05, 4)),
    };
  }
  return result;
}

/**
 * Evaluates one frame of the zenbot rig motion system.
 *
 * `frame` follows the existing figure contract (`mode`, `modeT`, `talk`,
 * `facing`, `gesture`, `jumpV`, `airKind`, `look`, `blink`/`eyeClose`, `t`).
 * `time` is monotonic seconds. The result depends only on the arguments: no
 * ambient clock, no `Math.random`, and no hidden previous-frame state.
 *
 * Deformer states use logo units and the fields understood by kit/rig.js:
 * `a` (degrees), `tx`/`ty` (logo units), `sx`/`sy` (scale).
 */
export function evaluateZenbotRig(frame = {}, time, options = {}) {
  const safeFrame = frame && typeof frame === 'object' ? frame : {};
  const safeOptions = options && typeof options === 'object' ? options : {};
  const t = normalizeTime(time, safeFrame);
  const mode = typeof safeFrame.mode === 'string' ? safeFrame.mode : 'idle';
  const resolved = resolveZenbotRigMotion(safeFrame, safeOptions);
  const partIds = Array.isArray(safeOptions.manifest?.parts)
    ? safeOptions.manifest.parts.map((part) => part?.id).filter((id) => typeof id === 'string')
    : null;
  const context = {
    mode,
    motionId: resolved.id,
    baseId: resolved.baseId,
    gait: null,
    partIds,
    hasSitFull: partIds ? partIds.includes('sit_full') : true,
  };

  const base = pose();
  if (resolved.baseId) {
    applyMotion(
      base,
      resolved.baseId,
      elapsedFor(resolved.baseId, 'base', safeFrame, safeOptions, t),
      t,
      { ...safeOptions, gaitFrame: safeFrame },
      context,
    );
  }

  const gesture = pose();
  let gestureElapsed = 0;
  if (resolved.gestureId) {
    gestureElapsed = elapsedFor(resolved.gestureId, 'gesture', safeFrame, safeOptions, t);
    applyMotion(gesture, resolved.gestureId, gestureElapsed, t, safeOptions, context);
  }

  const turning = safeOptions.turn || (safeOptions.previousFacing != null && safeFrame.facing != null &&
    normalizedFacing(safeOptions.previousFacing) !== normalizedFacing(safeFrame.facing));
  const face = safeFrame.explicitExpression || safeFrame.face || safeOptions.face;
  const expressive = face !== 'content' && !['neutral', 'sleepy'].includes(resolveExpressionFace(safeFrame, safeOptions));
  const articulate = !safeFrame.interaction && mode === 'sit' && !turning && resolved.baseId !== 'turn' &&
    resolved.gestureId !== 'spin' && (resolved.gestureId || expressive);
  const active = resolved.gestureId ? mergePose(base, gesture) : base;
  if (articulate) {
    // The gesture blend attenuates the base. Pin hips and feet after blending,
    // including during flap, which would otherwise lift the whole figure.
    setSittingLayers(active, context, 0);
    active.deformers.body.ty = SIT_POSE.bodyDrop;
    active.deformers.body.sy = 1;
    active.deformers.chest.a += active.deformers.body.a;
    active.deformers.body.a = 0;
    if (resolved.gestureId === 'shiver') {
      addDeformer(active, 'arm_l', { a:-69, ty:-5 });
      addDeformer(active, 'arm_r', { a:69, ty:-5 });
    }
    for (const leg of ['leg_l', 'leg_r']) {
      active.deformers[leg].ty = SIT_POSE.legY;
      active.deformers[leg].a = 0;
    }
  }
  active.hints.seatedArticulated = Boolean(articulate);
  if (!safeFrame.interaction) applySeatedContinuity(active, safeFrame, safeOptions, context, t);
  else if (mode === 'sit' || active.hints.sitFull || safeFrame.sit > 0) {
    setSittingLayers(active, context, 0);
    active.deformers.body.ty = 0;
    active.deformers.leg_l.ty = active.deformers.leg_r.ty = 0;
  }
  const sitFullWeight = clamp(finite(active.hints.sitFull, 0), 0, 1);
  if (resolved.gestureId && sitFullWeight > 0.01) {
    const gBody = gesture.deformers.body;
    const gChest = gesture.deformers.chest;
    const gHead = gesture.deformers.head;
    addDeformer(active, 'sit_full', {
      a: (gBody.a + gChest.a * 0.35 + gHead.a * 0.4) * sitFullWeight,
      tx: (gBody.tx + gHead.tx * 0.45) * sitFullWeight,
      ty: (gBody.ty + gHead.ty * 0.45) * sitFullWeight,
      sx: 1 + (gBody.sx - 1) * sitFullWeight,
      sy: 1 + (gBody.sy - 1) * sitFullWeight,
    });
  }

  if (sitFullWeight > .01 && (turning || resolved.baseId === 'turn')) {
    const overlay = pose();
    applyTurn(overlay, safeOptions.turnElapsed ?? safeOptions.motionT ?? safeFrame.motionT ?? .18);
    addDeformer(active, 'sit_full', scaledCopy(overlay.deformers.body, sitFullWeight));
    active.gaze = overlay.gaze;
    active.hints.turn = overlay.hints.turn;
  }
  if (sitFullWeight && safeFrame.talk > 0) {
    addDeformer(active, 'sit_full', { ty: -1.2 * sitFullWeight * Math.sin(t * 16) * clamp(safeFrame.talk, 0, 1) });
  }
  const breath = applyIdleBreath(active, t, safeOptions, context);

  if (resolved.id === 'walk' || resolved.id === 'run') {
    const elapsed = elapsedFor(resolved.id, 'base', safeFrame, safeOptions, t);
    context.gait = context.gait ?? applyGait(active, elapsed, safeOptions, resolved.id === 'run');
  }
  applySecondary(active, safeFrame, safeOptions, context);
  const interaction = safeFrame.interaction;
  if (interaction) {
    const p = interactionPose(interaction, t, safeFrame.facing);
    const d = active.deformers;
    Object.assign(d.body, { a: p.bodyRot ?? 0, sx: p.bodyScaleX ?? 1, sy: p.bodyScaleY ?? 1 });
    d.chest.ty += p.chestY ?? 0;
    d.head.a = p.headRot ?? 0;
    d.head.ty += (p.headY ?? 0) + (p.gazeY ?? 0) * .22;
    d.head.tx += (p.gazeX ?? 0) * .22;
    d.arm_l.a = p.armLRot ?? 0;
    d.arm_r.a = p.armRRot ?? 0;
    d.leg_l.a = p.legL ?? 0;
    d.leg_r.a = p.legR ?? 0;
    Object.assign(d.hair_back, { a: p.hairSway ?? 0, ty: p.hairY ?? 0 });
    Object.assign(d.skirt, { a: p.skirtSway ?? 0, ty: p.skirtY ?? 0 });
    if (interaction.kind === 'peek') active.gaze = { x: p.gazeX, y: p.gazeY, weight: 1 };
  }
  const deformers = finalizeDeformers(active, resolved.gestureId === 'spin');
  const alpha = {};
  for (const [id, value] of Object.entries(active.alpha ?? {})) {
    if (Number.isFinite(Number(value))) alpha[id] = clamp(Number(value), 0, 1);
  }

  const spec = resolved.id ? specOf(resolved.id) : null;
  const activeElapsed = resolved.id
    ? elapsedFor(
      resolved.gestureId ? resolved.gestureId : resolved.baseId,
      resolved.gestureId ? 'gesture' : 'base',
      safeFrame,
      safeOptions,
      t,
    )
    : 0;
  const progress = spec
    ? spec.loop
      ? wrap(activeElapsed, spec.seconds)
      : clamp(activeElapsed / spec.seconds, 0, 1)
    : 0;

  const gazeBase = baseGaze(safeFrame, safeOptions);
  const gazeMotion = active.gaze;
  const gazeWeight = gazeMotion ? clamp(finite(gazeMotion.weight, 0), 0, 1) : 0;
  const gazeX = clamp(
    gazeBase.x * (1 - gazeWeight) + finite(gazeMotion?.x, 0) * gazeWeight,
    -ZENBOT_RIG_LIMITS.gazeX,
    ZENBOT_RIG_LIMITS.gazeX,
  );
  const gazeY = clamp(
    gazeBase.y * (1 - gazeWeight) + finite(gazeMotion?.y, 0) * gazeWeight,
    -ZENBOT_RIG_LIMITS.gazeY,
    ZENBOT_RIG_LIMITS.gazeY,
  );

  const blink = clamp(
    Math.max(blinkAmount(safeFrame, t, safeOptions), finite(active.hints.eyeClose, 0)),
    0,
    1,
  );
  const mouth = talkParams(safeFrame, t, safeOptions);
  const faceMixRaw = safeFrame.faceMix ?? safeOptions.faceMix;
  let faceMix = clamp(finite(faceMixRaw, 1), 0, 1);
  const expressionAge = Number(safeOptions.expressionAge);
  if (Number.isFinite(expressionAge) && Number.isFinite(safeOptions.expressionFadeSeconds)) {
    faceMix = smoothstep(0, Math.max(0.001, safeOptions.expressionFadeSeconds), expressionAge);
  }

  const gait = context.gait ?? null;
  return {
    schemaVersion: MOTION_SCHEMA_VERSION,
    time: clean(t),
    ...(active.z && { z: active.z, tint: active.tint }),
    motion: {
      id: resolved.id,
      seatedArticulated: active.hints.seatedArticulated,
      gestureId: resolved.gestureId,
      baseId: resolved.baseId,
      layer: resolved.layer,
      elapsed: clean(activeElapsed),
      duration: spec?.seconds ?? null,
      progress: clean(progress),
      loop: Boolean(spec?.loop),
      phase: gait ? clean(gait.phase) : null,
      phaseRadians: gait ? clean(gait.phaseRadians) : null,
      cadence: gait ? clean(gait.cadence) : null,
      step: gait ? gait.step : null,
      gaitWeight: gait ? clean(gait.weight) : null,
    },
    expression: {
      face: resolveExpressionFace(interaction?.face ? interaction : safeFrame, safeOptions),
      mix: clean(faceMix),
      blink: clean(blink),
      eyeOpen: clean(1 - blink),
      drowse: clean(clamp(finite(safeFrame.drowse, 0), 0, 1)),
      gazeX: clean(gazeX),
      gazeY: clean(gazeY),
      gazeWeight: clean(gazeWeight),
    },
    mouth,
    params: {
      breath: clean(breath),
      blink: clean(blink),
      gazeX: clean(gazeX),
      gazeY: clean(gazeY),
      talk: clean(mouth.talk),
      bodyY: deformers.body.ty,
      bodyRot: deformers.body.a,
      headRot: deformers.head.a,
      armLRot: deformers.arm_l.a,
      armRRot: deformers.arm_r.a,
      hairSway: deformers.hair_back.a,
      skirtSway: deformers.skirt.a,
      legL: deformers.leg_l.a,
      legR: deformers.leg_r.a,
      squash: clean(1 - deformers.body.sy),
      turn: clean(finite(active.hints.turn, 0)),
      faceMix: clean(faceMix),
    },
    deformers,
    alpha,
  };
}

function deformerIdsOf(manifestOrDeformers) {
  if (manifestOrDeformers == null) return null;
  if (manifestOrDeformers instanceof Set) {
    return new Set([...manifestOrDeformers].filter((id) => typeof id === 'string'));
  }
  if (Array.isArray(manifestOrDeformers)) {
    return new Set(manifestOrDeformers.filter((id) => typeof id === 'string'));
  }
  if (typeof manifestOrDeformers !== 'object') {
    throw new TypeError('manifestOrDeformers must be a rig manifest, a deformer map, or an id array');
  }
  const group = manifestOrDeformers.deformers && typeof manifestOrDeformers.deformers === 'object'
    ? manifestOrDeformers.deformers
    : manifestOrDeformers;
  return new Set(Object.keys(group));
}

function aliasMapOf(manifestOrDeformers, options) {
  const explicit = options.aliases;
  if (explicit && typeof explicit === 'object') return explicit;
  const manifestBindings = manifestOrDeformers?.motionBindings?.deformers;
  if (manifestBindings && typeof manifestBindings === 'object') return manifestBindings;
  const group = manifestOrDeformers?.deformers;
  if (!group || typeof group !== 'object') return {};
  const aliases = {};
  for (const [name, definition] of Object.entries(group)) {
    const canonical = definition?.motionId ?? definition?.motionDeformer ?? definition?.canonicalId;
    if (typeof canonical === 'string' && ZENBOT_RIG_DEFORMER_IDS.includes(canonical)) aliases[canonical] = name;
  }
  return aliases;
}

/**
 * Adapts canonical motion deformer states to the ids present in a rig manifest.
 * Exact names are stable per RIG_CONTRACT.md; aliases cover future suffixing or
 * renamed sub-rigs. Missing ids are dropped (or throw when `strict` is true).
 */
export function adaptZenbotRigState(state, manifestOrDeformers, options = {}) {
  if (!state || typeof state !== 'object' || !state.deformers) {
    throw new TypeError('adaptZenbotRigState requires an evaluated motion state');
  }
  const ids = deformerIdsOf(manifestOrDeformers);
  const aliases = aliasMapOf(manifestOrDeformers, options);
  const mapping = {};
  const missing = [];
  const deformers = {};

  for (const canonical of ZENBOT_RIG_DEFORMER_IDS) {
    const requested = typeof aliases[canonical] === 'string' ? aliases[canonical] : canonical;
    const actual = ids == null || ids.has(requested)
      ? requested
      : ids.has(canonical)
        ? canonical
        : null;
    if (!actual) {
      missing.push(canonical);
      continue;
    }
    mapping[canonical] = actual;
    deformers[actual] = copyState(state.deformers[canonical]);
  }

  if (options.strict === true && missing.length) {
    throw new Error(`rig manifest is missing motion deformers: ${missing.join(', ')}`);
  }

  return {
    ...state,
    deformers,
    deformerMapping: mapping,
    missingDeformers: missing,
  };
}

/**
 * Creates a reusable adapter for one manifest. The returned function keeps the
 * stable canonical-to-manifest mapping between frames.
 */
export function createZenbotRigDeformerAdapter(manifestOrDeformers, options = {}) {
  const ids = deformerIdsOf(manifestOrDeformers);
  const aliases = aliasMapOf(manifestOrDeformers, options);
  return (state) => adaptZenbotRigState(state, ids, { ...options, aliases });
}
