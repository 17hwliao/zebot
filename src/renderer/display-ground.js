export const DISPLAY_GROUND_INSET = 16;

function validArea(area) {
  return Boolean(area)
    && [area.x, area.y, area.width, area.height].every(Number.isFinite)
    && area.width > 0
    && area.height > 0;
}

function contains(area, x, y) {
  return x >= area.x
    && x <= area.x + area.width
    && y >= area.y
    && y <= area.y + area.height;
}

function distanceSquared(area, x, y) {
  const dx = x < area.x
    ? area.x - x
    : x > area.x + area.width
      ? x - area.x - area.width
      : 0;
  const dy = y < area.y
    ? area.y - y
    : y > area.y + area.height
      ? y - area.y - area.height
      : 0;
  return dx * dx + dy * dy;
}

function nearest(areas, x, y) {
  let chosen = null;
  let best = Infinity;
  for (const area of areas) {
    const distance = distanceSquared(area, x, y);
    if (distance < best) {
      chosen = area;
      best = distance;
    }
  }
  return chosen;
}

export function displayForStagePoint(areas, x, y) {
  if (!Array.isArray(areas) || !Number.isFinite(x)) return null;
  const valid = areas.filter(validArea);
  if (!valid.length) return null;
  if (Number.isFinite(y)) {
    return valid.find((area) => contains(area, x, y)) ?? nearest(valid, x, y);
  }
  const primary = valid.find((area) => area.primary);
  if (primary && x >= primary.x && x <= primary.x + primary.width) return primary;
  const horizontal = valid.filter((area) => x >= area.x && x <= area.x + area.width);
  if (horizontal.length) {
    return horizontal.find((area) => area === primary) ?? horizontal[0];
  }
  return nearest(valid, x, primary ? primary.y + primary.height / 2 : 0);
}

export function floorForStagePoint(areas, x, y, fallback) {
  const area = displayForStagePoint(areas, x, y);
  if (!area) return fallback;
  return Math.min(fallback, area.y + area.height - DISPLAY_GROUND_INSET);
}

