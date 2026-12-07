const DEFAULT_MAX_FPS = 60;
const DEFAULT_ANCHOR_INTERVAL_MS = 250;
const DEFAULT_ANCHOR_HEARTBEAT_MS = 1000;
const DEFAULT_ANCHOR_EPSILON = 1;
const FRAME_TIMESTAMP_TOLERANCE_MS = 0.1;

function positive(value, fallback) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export class FramePacer {
  constructor({ maxFps = DEFAULT_MAX_FPS } = {}) {
    this.frameInterval = 1000 / positive(maxFps, DEFAULT_MAX_FPS);
    this.reset();
  }

  reset() {
    this.lastRenderAt = null;
    this.nextDeadline = null;
  }

  shouldRender(now) {
    if (!Number.isFinite(now)) return false;
    if (
      this.lastRenderAt === null
      || this.nextDeadline === null
      || now < this.lastRenderAt
    ) {
      this.lastRenderAt = now;
      this.nextDeadline = now + this.frameInterval;
      return true;
    }
    if (now + FRAME_TIMESTAMP_TOLERANCE_MS < this.nextDeadline) return false;

    this.lastRenderAt = now;
    this.nextDeadline += this.frameInterval;
    if (this.nextDeadline <= now) this.nextDeadline = now + this.frameInterval;
    return true;
  }
}

function dimension(anchor, longName, shortName) {
  if (Number.isFinite(anchor?.[longName])) return anchor[longName];
  if (Number.isFinite(anchor?.[shortName])) return anchor[shortName];
  return undefined;
}

function anchorChanged(next, last, epsilon) {
  const fields = [
    [next?.x, last?.x],
    [next?.y, last?.y],
    [dimension(next, 'width', 'w'), dimension(last, 'width', 'w')],
    [dimension(next, 'height', 'h'), dimension(last, 'height', 'h')],
  ];
  for (const [a, b] of fields) {
    if (!Number.isFinite(a) && !Number.isFinite(b)) continue;
    if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a - b) >= epsilon) return true;
  }
  return false;
}

export function shouldSendAnchor(
  now,
  lastSentAt,
  next,
  last,
  {
    intervalMs = DEFAULT_ANCHOR_INTERVAL_MS,
    epsilon = DEFAULT_ANCHOR_EPSILON,
    heartbeatMs = DEFAULT_ANCHOR_HEARTBEAT_MS,
  } = {},
) {
  if (!Number.isFinite(now) || !next || typeof next !== 'object') return false;
  if (!last || typeof last !== 'object') return true;
  if (!Number.isFinite(lastSentAt) || now < lastSentAt) return true;

  const interval = positive(intervalMs, DEFAULT_ANCHOR_INTERVAL_MS);
  const heartbeat = Math.max(interval, positive(heartbeatMs, DEFAULT_ANCHOR_HEARTBEAT_MS));
  const elapsed = now - lastSentAt;
  if (elapsed < interval) return false;
  if (elapsed >= heartbeat) return true;
  return anchorChanged(next, last, positive(epsilon, DEFAULT_ANCHOR_EPSILON));
}

export function nextHitState(previous, next) {
  const hit = Boolean(next);
  return { hit, changed: Boolean(previous) !== hit };
}
