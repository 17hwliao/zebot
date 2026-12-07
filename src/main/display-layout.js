function workAreaOf(display) {
  const area = display?.workArea;
  if (!area || typeof area !== 'object') return null;
  const { x, y, width, height } = area;
  if (![x, y, width, height].every(Number.isFinite)) return null;
  if (width <= 0 || height <= 0) return null;
  return { x, y, width, height };
}

function validEntries(displays) {
  if (!Array.isArray(displays)) return [];
  const entries = [];
  for (const display of displays) {
    const area = workAreaOf(display);
    if (area) entries.push({ display, area });
  }
  return entries;
}

function nonNegativeFinite(value, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : fallback;
}

function finitePoint(point) {
  return Boolean(point) && Number.isFinite(point.x) && Number.isFinite(point.y);
}

function finiteBounds(bounds) {
  return Boolean(bounds)
    && [bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)
    && bounds.width >= 0
    && bounds.height >= 0;
}

export function virtualDesktopBounds(displays, padding = 0) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;

  for (const { area } of validEntries(displays)) {
    left = Math.min(left, area.x);
    top = Math.min(top, area.y);
    right = Math.max(right, area.x + area.width);
    bottom = Math.max(bottom, area.y + area.height);
  }

  if (left === Infinity) return null;

  const inset = nonNegativeFinite(padding);
  const x = Math.floor(left - inset);
  const y = Math.floor(top - inset);
  const endX = Math.ceil(right + inset);
  const endY = Math.ceil(bottom + inset);
  return { x, y, width: endX - x, height: endY - y };
}

export function displayForPoint(displays, point) {
  if (!finitePoint(point)) return null;
  const entries = validEntries(displays);

  for (const { display, area } of entries) {
    if (
      point.x >= area.x
      && point.x <= area.x + area.width
      && point.y >= area.y
      && point.y <= area.y + area.height
    ) {
      return display;
    }
  }

  let nearest = null;
  let nearestDistanceSquared = Infinity;
  for (const { display, area } of entries) {
    const dx = point.x < area.x
      ? area.x - point.x
      : point.x > area.x + area.width
        ? point.x - area.x - area.width
        : 0;
    const dy = point.y < area.y
      ? area.y - point.y
      : point.y > area.y + area.height
        ? point.y - area.y - area.height
        : 0;
    const distanceSquared = dx * dx + dy * dy;
    if (distanceSquared < nearestDistanceSquared) {
      nearest = display;
      nearestDistanceSquared = distanceSquared;
    }
  }
  return nearest;
}

export function startupDisplay(displays, point, primaryId) {
  const entries = validEntries(displays);
  if (!entries.length) return null;
  const atPoint = displayForPoint(displays, point);
  if (atPoint) return atPoint;
  return entries.find(({ display }) => display.id === primaryId)?.display
    ?? entries[0].display;
}

export function resolveActiveDisplay(displays, activeId, cursorPoint, primaryId) {
  const entries = validEntries(displays);
  if (!entries.length) return null;
  if (activeId != null) {
    const existing = entries.find(({ display }) => display.id === activeId)?.display;
    if (existing) return existing;
  }
  return startupDisplay(displays, cursorPoint, primaryId);
}

export function clampAnchorToWorkArea(anchor, workArea) {
  if (!anchor || typeof anchor !== 'object') return null;
  const area = workAreaOf({ workArea });
  if (!area) return null;
  const width = Math.max(1, Math.min(area.width, nonNegativeFinite(anchor.width, 160)));
  const height = Math.max(1, Math.min(area.height, nonNegativeFinite(anchor.height, 220)));
  const rawX = Number.isFinite(anchor.x) ? anchor.x : area.width * 0.7 - width / 2;
  const rawY = Number.isFinite(anchor.y) ? anchor.y : area.height - height;
  const x = Math.max(0, Math.min(area.width - width, rawX));
  const y = Math.max(0, Math.min(area.height - height, rawY));
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
}

export function clampPointToVirtualDesktop(point, bounds, margin = 0) {
  if (!finitePoint(point) || !finiteBounds(bounds)) return null;
  const inset = nonNegativeFinite(margin);
  const minX = bounds.x + inset;
  const maxX = bounds.x + bounds.width - inset;
  const minY = bounds.y + inset;
  const maxY = bounds.y + bounds.height - inset;

  return {
    x: minX <= maxX
      ? Math.max(minX, Math.min(maxX, point.x))
      : bounds.x + bounds.width / 2,
    y: minY <= maxY
      ? Math.max(minY, Math.min(maxY, point.y))
      : bounds.y + bounds.height / 2,
  };
}
