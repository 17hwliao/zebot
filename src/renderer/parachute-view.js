import { toStage } from './pet-physics.js';

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

function svg(parent, name, attrs = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  parent.append(node);
  return node;
}

const ink = '#24293d';
const gold = '#ffdc68';
const group = (parent, transform) => svg(parent, 'g', { transform });
const path = (parent, d, fill = 'none', attrs = {}) => svg(parent, 'path', { d, fill, ...attrs });
const stroke = (parent, d, width, color = ink) => path(parent, d, 'none', { stroke: color, 'stroke-width': width });
const oval = (parent, cx, cy, rx, ry, fill, attrs = {}) =>
  svg(parent, 'ellipse', { cx, cy, rx, ry, fill, stroke: 'none', ...attrs });

function star(parent, x, y, size, fill = gold, outline = '#ad633a') {
  path(group(parent, `translate(${x} ${y}) scale(${size / 10})`),
    'M0 -11 Q2 -2 10 0 Q2 2 0 11 Q-2 2 -10 0 Q-2 -2 0 -11Z', fill,
    { stroke: outline, 'stroke-width': 1.7 });
}

function bow(parent, transform, color) {
  const knot = group(parent, transform);
  for (const side of [-1, 1]) {
    const loop = group(knot, `scale(${side} 1)`);
    path(loop, 'M2 0 Q28 -28 27 -7 Q31 19 6 9Z', color);
    stroke(loop, 'M9 3 L17 1', 2, '#ffffffa8');
    stroke(loop, 'M16 -6 L21 -8', 3, '#fff');
  }
  oval(knot, 0, 2, 7, 7, gold, { stroke: ink });
  oval(knot, -2, 0, 2, 2, '#fff');
}

function ears(parent, type) {
  if (type === 'bunny') {
    path(parent, 'M-49 -28 C-98 -76 -43 -110 -25 -38 M23 -37 C29 -99 99 -75 72 -39 Q64 -30 55 -49 L46 -32', '#fffced');
    stroke(parent, 'M-44 -45 Q-63 -79 -48 -67 Q-40 -61 -36 -47 M35 -46 Q42 -64 54 -62', 8, '#ffafbd');
  } else if (type === 'cat') {
    for (const side of [-1, 1]) {
      const ear = group(parent, `scale(${side} 1)`);
      path(ear, 'M26 -39 Q69 -88 77 -69 Q87 -42 78 -8Z', '#fff6e4');
      path(ear, 'M40 -40 Q68 -71 70 -59 Q76 -40 69 -22Z', '#ff99ac', { stroke: '#ec8298', 'stroke-width': 2 });
      stroke(ear, 'M58 -44 L64 -50', 4, '#ffdddb');
    }
  }
}

function trim(parent, type) {
  switch (type) {
    case 'bow':
      path(parent, 'M-2 -51 C-32 -90 40 -92 23 -59 Q15 -51 11 -62 C26 -78 -10 -77 4 -54Z', '#bdeaff');
      bow(parent, 'translate(-39 -47) rotate(-17)', '#479efe');
      star(parent, 41, -44, 10);
      break;
    case 'moon':
      path(parent, 'M-4 -81 A21 21 0 1 0 14 -48 Q-15 -45 -4 -81Z', gold);
      stroke(parent, 'M-14 -71 L-17 -65', 4, '#fff');
      star(parent, 12, -65, 10);
      star(parent, 39, -41, 6, '#fff', '#8d69c3');
      break;
    case 'blossoms':
      for (const side of [-1, 1]) {
        const edge = group(parent, `scale(${side} 1)`);
        bow(edge, 'translate(49 -38) rotate(23) scale(.85)', '#ff82a8');
        path(edge, 'M14 -50 Q2 -71 15 -66 Q28 -73 14 -50Z', '#ffb9cd', { stroke: '#b64a78', 'stroke-width': 1.8 });
      }
      break;
    case 'cat':
      star(parent, 43, -36, 9);
      break;
    case 'bunny':
      bow(parent, 'translate(39 -41) rotate(14) scale(.62)', '#68dacc');
      break;
  }
}

function eye(parent, x, face) {
  const g = group(parent, `translate(${x} 0)`);
  oval(g, 0, 0, 12.5, 16, 'url(#chute-iris)', { stroke: ink, 'stroke-width': 2.4 });
  oval(g, 0, -2, 7, 11, '#2a2246');
  stroke(g, 'M-7 10 Q0 16 7 10', 2.7, '#ffe3fb');
  const side = x < 0 ? -1 : 1;
  stroke(g, `M${-10 * side} -9 Q0 -21 ${11 * side} -10 l${5 * side} -3`, 3.8);
  if (face === 'sparkle') star(g, 0, 0, 10, gold, '#fff6b6');
  oval(g, -5, -8, 4.2, 4.5, '#fff');
  oval(g, 6, 5, 2.6, 2.6, '#fff');
}

function drawFace(parent, face) {
  const g = svg(parent, 'g', { class: 'chute-face', transform: 'translate(0 3)' });
  for (const side of [-1, 1]) {
    const half = group(g, `scale(${side} 1)`);
    oval(half, 45, 15, 19, 11, 'url(#chute-blush)');
    if (face === 'shy') {
      stroke(half, 'M39 13 l-3 6 M46 12 l-3 7 M53 12 l-3 6', 2, '#d85c79');
    } else {
      oval(half, 51, 13, 3, 1.7, '#fff8eb');
    }
    switch (face) {
      case 'smile':
        stroke(half, 'M15 3 Q26 -18 38 3', 5.7);
        stroke(half, 'M35 -1 L40 -4', 3.4);
        star(half, 71, 3, side === 1 ? 10 : 7);
        break;
      case 'wink':
        if (side === 1) stroke(half, 'M38 -7 Q25 -5 16 5 Q27 1 37 7', 5);
        else eye(g, -25, face);
        stroke(half, 'M57 9 l17 -4 M57 15 l16 4', 2.6, '#974c64');
        break;
      case 'cozy':
        stroke(half, 'M14 -2 Q27 12 39 -3', 4.7);
        stroke(half, 'M56 7 Q69 19 55 26', 2.4, '#6bb9b7');
        break;
      default:
        eye(g, 26 * side, face);
    }
  }
  if (face === 'smile') {
    stroke(g, 'M-10 11 Q0 27 10 11', 3.8);
  } else if (face === 'wink') {
    stroke(g, 'M-13 12 Q-9 24 0 13 Q9 24 13 12', 3.5);
    oval(g, 0, 9, 3.5, 2.5, '#c85973');
  } else if (face === 'sparkle') {
    path(g, 'M-10 10 Q0 13 10 10 C9 31 -9 31 -10 10Z', '#8a364d');
    oval(g, 0, 20, 5.4, 3.4, '#ff96a7');
    star(g, -69, 3, 8, '#fff', '#a56ad6');
    path(g, 'M68 9 C44 -3 65 -14 68 -4 C77 -14 88 0 68 9Z', '#ff80a2', { stroke: '#fff', 'stroke-width': 2 });
  } else if (face === 'shy') {
    stroke(g, 'M-6 17 Q0 11 6 17', 3.4);
    for (const x of [-68, 68]) {
      const flower = group(g, `translate(${x} 0)`);
      for (let i = 0; i < 5; i++) oval(flower, 0, -6, 4, 5, '#fff', { transform: `rotate(${72 * i})` });
      oval(flower, 0, 0, 3.5, 3.5, gold);
    }
  } else {
    stroke(g, 'M-6 12 Q0 19 6 12', 3.4);
    star(g, -70, 0, 8);
    stroke(g, 'M70 5 V-13 l7 4', 3.7, '#328b9c');
    oval(g, 66, 5, 6, 4.8, '#328b9c');
  }
}

function drawCanopy(parent, theme) {
  parent.replaceChildren();
  parent.dataset.canopy = theme.id;
  const defs = svg(parent, 'defs');
  function gradient(id, colors) {
    const node = svg(defs, 'linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 });
    colors.forEach((color, i) => svg(node, 'stop', { offset: i / (colors.length - 1), 'stop-color': color }));
  }
  gradient('chute-dome', [theme.top, theme.mid, theme.rim]);
  gradient('chute-iris', [ink, theme.iris]);
  const blush = svg(defs, 'radialGradient', { id: 'chute-blush' });
  svg(blush, 'stop', { offset: 0, 'stop-color': '#ff7897' });
  svg(blush, 'stop', { offset: 1, 'stop-color': '#ff95ab', 'stop-opacity': 0 });

  ears(parent, theme.ornament);
  const rim = 'C99 55 70 56 61 39 C53 56 29 56 20 41 C11 58 -11 58 -20 41 C-29 56 -53 56 -61 39 C-70 56 -99 55 -102 33';
  path(parent, 'M-102 33 C-93 -83 93 -83 102 33 ' + rim + 'Z', 'url(#chute-dome)');
  path(parent, 'M-99 33 Q-81 48 -61 29 Q-40 45 -20 31 Q0 47 20 31 Q40 45 61 29 Q81 48 99 33 ' + rim,
    '#ffffff8c', { stroke: 'none' });
  stroke(parent, 'M-74 -10 Q-65 -22 -49 -28', 6.5, '#ffffffcd');
  oval(parent, -80, 0, 3, 4, '#ffffffcb');
  stroke(parent, 'M70 -12 Q80 -3 83 10', 4, '#ffffff90');
  trim(parent, theme.ornament);
  drawFace(parent, theme.face);
}

function drawSign(sign, tag, theme) {
  sign.replaceChildren();
  sign.setAttribute('stroke', theme.accent);
  const tails = svg(sign, 'g');
  const plate = svg(sign, 'rect', { y: -13, height: 26, rx: 13, fill: '#fffdf9' });
  const badge = svg(sign, 'text', { y: 0, class: 'chute-badge' });
  const label = svg(sign, 'text', { y: 0, class: 'chute-label' });
  badge.textContent = tag.badge;
  label.textContent = tag.text;
  const badgeWidth = badge.getComputedTextLength();
  const half = Math.ceil((badgeWidth + label.getComputedTextLength() + 40) / 2);
  plate.setAttribute('x', -half);
  plate.setAttribute('width', half * 2);
  badge.setAttribute('x', -half + 13);
  const split = -half + 20 + badgeWidth;
  oval(sign, split, 0, 2.6, 2.6, theme.accent);
  label.setAttribute('x', split + 7);
  for (const side of [-1, 1]) {
    path(group(tails, `scale(${side} 1) translate(${half - 7} 1)`),
      'M-5 -5 Q7 -9 21 -6 L15 3 L20 12 Q7 9 -5 13Z', theme.rim);
  }
  return half + 16;
}

export function createParachuteView(root) {
  const ropes = svg(root, 'g', { class: 'chute-lines' });
  const lines = [-87, -35, 35, 87].map(x => ({ x, node: path(ropes, '') }));
  const canopy = svg(root, 'g', { class: 'chute-canopy' });
  const sign = svg(root, 'g', { class: 'chute-sign' });
  let open = 0, currentTag, currentTheme, halfWidth;
  root.setAttribute('display', 'none');

  function render(frame, tag, theme, scale, reducedMotion) {
    const blend = frame?.interaction.fallBlend ?? 0;
    const k = clamp((blend - .12) / .60, 0, 1);
    const target = tag && theme ? k * k * (3 - 2 * k) : 0;
    // A short drop may land before the canopy has fully inflated.
    open = frame?.phase === 'landing' ? Math.min(open, target) : target;
    if (!open) {
      if (currentTag) root.setAttribute('display', 'none');
      currentTag = null;
      return null;
    }
    root.removeAttribute('display');
    if (currentTheme !== theme) drawCanopy(canopy, theme);
    if (currentTag !== tag || currentTheme !== theme) halfWidth = drawSign(sign, tag, theme);
    currentTag = tag;
    currentTheme = theme;

    const { xf, area } = frame;
    const anchor = toStage(xf, 128, 12);
    const swing = reducedMotion ? 0 : clamp(-xf.rot * .45, -6, 6);
    const stretch = open * (1 + (reducedMotion ? 0 : .06 * Math.sin(Math.PI * k)));
    // Reserve the rig's hair tuft above its local head anchor. Scale the entire
    // illustration uniformly near the ceiling instead of flattening its face.
    const bottom = anchor.y - 65 * scale;
    const size = Math.max(.84, scale);
    const textSize = Math.min(Math.max(.94, scale), (area.width / 2 - 8) / halfWidth);
    const fit = clamp((bottom - area.y - 8) / (151 * size + 43 * textSize), 0, stretch);
    const cloth = size * fit;
    const ribbon = textSize * fit;
    const half = Math.max(110 * cloth, halfWidth * ribbon) + 5;
    const x = clamp(anchor.x, area.x + half, area.x + area.width - half);
    const signY = bottom - 16 * ribbon;
    const centerY = signY - 27 * ribbon - 52 * cloth;
    const angle = swing * Math.PI / 180;
    for (const { x: seam, node } of lines) {
      const startX = x + (seam * Math.cos(angle) - 46 * Math.sin(angle)) * cloth;
      const startY = centerY + (46 * Math.cos(angle) + seam * Math.sin(angle)) * cloth;
      const endX = anchor.x + seam * .43 * scale;
      node.setAttribute('d', `M${startX} ${startY} Q${(startX + endX) / 2} ${signY + 16 * ribbon} ${endX} ${anchor.y + 14 * scale}`);
    }
    canopy.setAttribute('transform', `translate(${x} ${centerY}) rotate(${swing}) scale(${cloth})`);
    sign.setAttribute('transform', `translate(${x} ${signY}) scale(${ribbon})`);
    root.setAttribute('opacity', Math.min(1, open * 2));
    return { x, y: centerY - 99 * cloth };
  }

  return { render, get open() { return open; } };
}
