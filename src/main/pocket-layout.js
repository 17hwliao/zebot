export const DEFAULT_PET_SCALE = 0.7;

export function normalizePetScale(value) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.round(Math.max(0.45, Math.min(1.25, value)) * 100) / 100
    : DEFAULT_PET_SCALE;
}

export function pocketSide(anchor, area, preferredSide = null) {
  const width = Math.min(352, area.width - 16);
  const right = anchor.x + anchor.width + 12;
  const left = anchor.x - width - 12;
  const rightFits = right + width <= area.x + area.width - 8;
  const leftFits = left >= area.x + 8;
  if (preferredSide === 'right' && rightFits) return 'right';
  if (preferredSide === 'left' && leftFits) return 'left';
  return rightFits ? 'right' : 'left';
}

export function pocketBounds(anchor, area, preferredSide = null) {
  const width = Math.min(352, area.width - 16);
  const height = Math.min(488, area.height - 16);
  const preferred = pocketSide(anchor, area, preferredSide) === 'right'
    ? anchor.x + anchor.width + 12
    : anchor.x - width - 12;
  return {
    x: Math.round(Math.max(area.x + 8, Math.min(area.x + area.width - width - 8, preferred))),
    y: Math.round(Math.max(area.y + 8, Math.min(area.y + area.height - height - 8, anchor.y + anchor.height - height))),
    width, height,
  };
}
