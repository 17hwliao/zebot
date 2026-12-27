export const FOLD_SHAPES = Object.freeze(['bubble-left', 'bubble-right', 'panel', 'ribbon']);

function variantIndex(value) {
  return [1, 2].includes(Number(value)) ? Number(value) : 0;
}

// All coordinates are border-box pixels. Only the long edges scale with the host.
export function foldedOutlinePath(w, h, shape = 'panel', variant = 0) {
  if (![w, h].every(Number.isFinite) || w < 32 || h < 16 || !FOLD_SHAPES.includes(shape)) return '';
  const v = variantIndex(variant);
  const ridge = w * [.41, .62, .52][v];
  let points;
  if (shape === 'ribbon') {
    points = [[2,4],[ridge,1],[w-2,3],[w-10,h/2],[w-2,h-2],
      [ridge+5,h-4],[ridge,h-1],[2,h-3],[10,h/2]];
  } else if (shape === 'panel') {
    points = [[2,5],[ridge,1],[w-5,4],[w-2,h*.36],[w-5,h*.55],[w-2,h-5],
      [w-ridge,h-1],[w-ridge-8,h-4],[5,h-2],[2,h*.64],[5,h*.43]];
  } else {
    if (h < 32) return '';
    const y = Math.min(19, h * .24);
    const span = Math.min(24, h - y - 7);
    const root = 17;
    const tip = root - 16;
    const tail = [
      [[root,y+span],[tip,y+span*.84],[10,y+span*.48],[6,y+span*.28],[root,y]],
      [[root,y+span],[tip,y+span*.24],[root,y]],
      [[root,y+span],[6,y+span*.7],[10,y+span*.54],[tip,y+span*.18],[root,y]],
    ][v];
    points = [[root,4],[ridge,1],[w-2,4],[w-5,h*.45],[w-2,h-4],
      [w-ridge,h-1],[root,h-4],...tail];
    if (shape === 'bubble-right') points = points.map(([x, y]) => [w-x,y]);
  }
  return 'M' + points.map(pair => pair.join(' ')).join(' L') + ' Z';
}

const svgNode = tag => document.createElementNS('http://www.w3.org/2000/svg', tag);

export function createFoldedFrames() {
  const frames = new Map();
  const dirtySet = new Set();
  let frameId = null;
  let writeCount = 0;
  let destroyed = false;
  const observer = new ResizeObserver(entries => {
    for (const { target } of entries) enqueue(target);
  });

  function enqueue(element) {
    if (!frames.has(element)) return;
    dirtySet.add(element);
    frameId ??= requestAnimationFrame(flush);
  }

  function flush() {
    frameId = null;
    const changes = [];
    const removed = [];
    for (const element of dirtySet) {
      if (!element.isConnected) { removed.push(element); continue; }
      const record = frames.get(element);
      const { width, height } = element.getBoundingClientRect();
      const shape = element.dataset.pfFold;
      const variant = variantIndex(element.dataset.pfFoldVariant);
      const signature = [width, height, shape, variant].join('/');
      if (!width || !height || signature === record.signature) continue;
      changes.push({ record, width, height, shape, variant, signature });
    }
    dirtySet.clear();
    for (const element of removed) unmount(element);
    for (const { record, width, height, shape, variant, signature } of changes) {
      const path = foldedOutlinePath(width, height, shape, variant);
      record.svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      record.shadow.setAttribute('transform', shape === 'bubble-right' ? 'translate(-3 3)' : 'translate(3 3)');
      record.shadow.setAttribute('d', path);
      record.face.setAttribute('d', path);
      record.signature = signature;
      writeCount++;
    }
  }

  function mount(root = document) {
    if (destroyed) return;
    const hosts = [...root.querySelectorAll('[data-pf-fold]')];
    if (root.matches?.('[data-pf-fold]')) hosts.unshift(root);
    for (const element of hosts) {
      if (!frames.has(element)) {
        const svg = svgNode('svg'), shadow = svgNode('path'), face = svgNode('path');
        svg.setAttribute('class', 'pf-fold');
        svg.setAttribute('aria-hidden', 'true');
        face.setAttribute('vector-effect', 'non-scaling-stroke');
        svg.append(shadow, face);
        element.prepend(svg);
        frames.set(element, { svg, shadow, face });
        observer.observe(element, { box: 'border-box' });
      }
      enqueue(element);
    }
  }

  function refresh(root = document) {
    for (const element of frames.keys()) {
      if (!element.isConnected || root.contains(element)) enqueue(element);
    }
  }

  function unmount(element) {
    const record = frames.get(element);
    if (!record) return;
    observer.unobserve(element);
    dirtySet.delete(element);
    record.svg.remove();
    frames.delete(element);
    if (!dirtySet.size && frameId !== null) {
      cancelAnimationFrame(frameId);
      frameId = null;
    }
  }

  function destroy() {
    destroyed = true;
    for (const element of frames.keys()) unmount(element);
    observer.disconnect();
  }

  return { mount, refresh, unmount, destroy, stats: () => ({ activeCount: frames.size, writeCount }) };
}
