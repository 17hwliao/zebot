import { ZENBOT_EXPRESSION_IDS, listZenbotAssets, resolveZenbotSpriteSkin, validateZenbotManifest } from '../characters/zenbot-manifest.js';
import { ZENBOT_GESTURES, ZENBOT_PARTICLES, chooseZenbotMotion, spinPose, turnPose } from '../characters/zenbot-rig-motions.js';

export { ZENBOT_GESTURES, ZENBOT_PARTICLES, chooseZenbotMotion };

const SVG_NS = 'http://www.w3.org/2000/svg';
const IMAGE_CACHE_LIMIT = 128;
let serial = 0;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function copyJson(value) {
  if (Array.isArray(value)) return value.map(copyJson);
  if (!value || typeof value !== 'object') return value;
  const copy = {};
  for (const [key, item] of Object.entries(value)) copy[key] = copyJson(item);
  return copy;
}

function svgNode(doc, name, attrs = {}) {
  const node = doc.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) {
    if (value != null) node.setAttribute(key, String(value));
  }
  return node;
}

function setAttr(node, name, value) {
  const text = String(value);
  if (node.getAttribute(name) !== text) node.setAttribute(name, text);
}

function joinUrl(baseUrl, file) {
  return `${baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`}${file}`;
}

function normalizeCalibration(value = {}) {
  const x = value.x == null ? 0 : Number(value.x);
  const y = value.y == null ? 0 : Number(value.y);
  const scale = value.scale == null ? 1 : Number(value.scale);
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('calibration x and y must be finite numbers');
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('calibration scale must be greater than zero');
  return { x, y, scale };
}

export function chooseZenbotExpression(face, aliases = {}) {
  const name = typeof face === 'string' && face ? face : 'neutral';
  const resolved = typeof aliases[name] === 'string' ? aliases[name] : name;
  return ZENBOT_EXPRESSION_IDS.includes(resolved) ? resolved : 'neutral';
}

export function spritePose(frame, turning = false, aliases = {}) {
  const { mode, interaction: i, explicitExpression } = frame;
  const expression = chooseZenbotExpression(explicitExpression ?? i?.face ?? frame.face, aliases);
  if (i) {
    let motion = null;
    if (i.kind === 'held') {
      if (Math.abs(i.swingAngle) > 16 || (i.shakeEnergy ?? i.shakeIntensity) > .55) motion = 'shiver';
      else if (i.face === 'dizzy') motion = 'dizzy';
    } else if (i.kind === 'air') {
      motion = i.fallBlend > .25 ? (explicitExpression ? null : 'flap') : 'jump';
    } else if (i.kind === 'landing') motion = 'stand';
    return { motion, seated: false, expression };
  }
  const leaving = ['walk','run','crouch','air','land','wake','dance','look','stand'].includes(mode);
  const seated = !leaving && (mode === 'sit' || mode === 'sleep' || frame.sit > .45);
  const gesture = frame.gesture?.kind;
  if (mode === 'sit' && !turning && gesture !== 'spin' && ZENBOT_GESTURES.includes(gesture)) {
    return { motion: 'sit-' + gesture, seated, expression };
  }
  const motion = seated ? (mode === 'sleep' ? 'sleep' : 'sit') : chooseZenbotMotion(frame, { turn: turning });
  return { motion, seated, expression };
}

export function selectSpriteFrameIndex(id, asset, frame, turnProgress, elapsed) {
  const count = asset.frames?.length ?? 1;
  if (count <= 1) return 0;
  if ((id === 'walk' || id === 'run') && Number.isFinite(frame.gaitPhase)) {
    const phase = ((frame.gaitPhase % 1) + 1) % 1;
    return Math.floor(phase * count) % count;
  }
  if (id === 'turn' && turnProgress < 1) {
    return Math.min(count - 1, Math.floor(clamp(turnProgress, 0, 1) * count));
  }
  const k = clamp(frame.gesture?.k ?? 0, 0, .9999);
  if ((id === 'shake' || id === 'sit-shake') && count >= 4) {
    return [0, 1, 2, 1, 0, 1, 2, 3][Math.floor(k * 8)];
  }
  if (id === 'sit-nod') return Math.floor(k * 4) % 2;
  if (id === 'sit-wave') return Math.floor(k * 12) % 2;
  if (id === 'sit-bow') return k >= .1 && k <= .78 ? 0 : 1;
  if ((id === 'flap' || id === 'sit-flap') && frame.gesture?.kind === 'flap' && frame.interaction?.kind !== 'air') {
    return Math.floor(k * count * 2.5) % count;
  }
  const index = Math.max(0, Math.floor(elapsed * (asset.fps ?? 12)));
  return asset.loop ? index % count : Math.min(index, count - 1);
}

export function spriteTransform(frame, pose, turnProgress, snap, reduced, { multiFrame = false } = {}) {
  const { mode, gesture, t, interaction } = frame;
  const k = clamp(gesture?.k ?? 0, 0, 1);
  const wave = Math.sin(Math.PI * k);
  const breath = reduced || interaction || (!pose.seated && pose.motion) ? 0 :
    Math.sin(t * 2 * Math.PI / (mode === 'sleep' ? 5.4 : 4.2));
  let sx = 1 - .003 * breath + .055 * snap, sy = 1 + .008 * breath - .065 * snap;
  let tx = 0, ty = -.6 * breath, a = 0;
  if (interaction?.kind === 'landing') sy -= .06 * (interaction.landingK ?? 0);
  if (!interaction) {
    if (mode === 'walk' || mode === 'run') {
      if (!multiFrame) ty -= 2 * Math.abs(Math.sin(t * (mode === 'run' ? 17 : 10)));
      else if (!reduced) ty -= .6 * Math.sin(t * Math.PI * 2 / 4.2);
    }
    if (mode === 'dance') {
      if (!multiFrame) { ty -= 5 * Math.abs(Math.sin(t * 7)); a += 5 * Math.sin(t * 7); }
      else if (!reduced) { ty -= 1.6 * Math.abs(Math.sin(t * 6.5)); a += 1.1 * Math.sin(t * 3.25); }
    }
    if (!reduced) ty += Math.sin(t * 24) * (frame.talk ?? 0);
    if (turnProgress < 1) {
      const turn = turnPose(turnProgress);
      tx += turn.tx; ty += turn.ty; a += turn.a * (multiFrame ? .45 : 1);
      sx *= 1 + (multiFrame ? .22 : .7) * (turn.sx - 1); sy *= turn.sy;
    }
    const drawnSeat = multiFrame && pose.seated;
    switch (gesture?.kind) {
      case 'nod': sy -= (drawnSeat ? .008 : .04) * wave; ty += (drawnSeat ? .5 : 2) * wave; a += (drawnSeat ? .5 : 2) * wave; break;
      case 'shake':
        if (multiFrame) a += 1.6 * Math.sin(4 * Math.PI * k) * (1-k);
        else tx += 4 * Math.sin(6 * Math.PI * k) * (1-k);
        break;
      case 'wave': a -= (drawnSeat ? .7 : 3) * Math.sin(8 * Math.PI * k) * wave; ty -= (drawnSeat ? .6 : 3) * wave; break;
      case 'bow': a += (drawnSeat ? 1 : 7) * wave; sy -= (drawnSeat ? .012 : .09) * wave; break;
      case 'shiver': tx += Math.sin(t * 52) * (drawnSeat ? .35 : 2) * wave; break;
      case 'flap': ty -= (drawnSeat ? .7 : multiFrame ? 3 : 6) * wave; sy += (drawnSeat ? .006 : .025) * Math.sin(t * 28) * wave; break;
      case 'spin': {
        const spin = spinPose(k);
        sx = spin.sx; sy *= spin.sy; ty += spin.ty; a += spin.a;
        break;
      }
    }
  }
  return { sx, sy, tx, ty, a };
}

function createLayer(doc, className) {
  const element = svgNode(doc, 'g', { class: className, opacity: 0, 'pointer-events': 'none' });
  const viewport = svgNode(doc, 'svg', {
    preserveAspectRatio: 'none',
    overflow: 'hidden',
  });
  const image = svgNode(doc, 'image', { preserveAspectRatio: 'none' });
  viewport.append(image);
  element.append(viewport);
  return { element, viewport, image, url: null, asset: null };
}

function createGuide(doc, manifest) {
  const [centerX, feetY] = [manifest.drawing.centerX, manifest.drawing.feetY];
  const [hitX, hitY, hitRadius] = manifest.defaults.hit;
  const [bubbleX, bubbleY] = manifest.defaults.bubbleAnchor;
  const group = svgNode(doc, 'g', {
    class: 'zenbot-calibration',
    display: 'none',
    'pointer-events': 'none',
  });
  const common = {
    fill: 'none',
    stroke: '#63d8ff',
    'stroke-width': 1.5,
    'vector-effect': 'non-scaling-stroke',
  };
  group.append(
    svgNode(doc, 'line', {
      ...common,
      x1: centerX,
      y1: feetY - manifest.drawing.logoHeight - 24,
      x2: centerX,
      y2: feetY + 10,
      'stroke-dasharray': '5 4',
    }),
    svgNode(doc, 'line', {
      ...common,
      x1: centerX - 120,
      y1: feetY,
      x2: centerX + 120,
      y2: feetY,
    }),
    svgNode(doc, 'circle', {
      ...common,
      cx: hitX,
      cy: hitY,
      r: hitRadius,
      opacity: 0.55,
    }),
    svgNode(doc, 'circle', {
      ...common,
      cx: bubbleX,
      cy: bubbleY,
      r: 5,
      fill: '#63d8ff',
    }),
    svgNode(doc, 'line', {
      ...common,
      x1: bubbleX - 10,
      y1: bubbleY,
      x2: bubbleX + 10,
      y2: bubbleY,
    }),
    svgNode(doc, 'line', {
      ...common,
      x1: bubbleX,
      y1: bubbleY - 10,
      x2: bubbleX,
      y2: bubbleY + 10,
    }),
  );
  return group;
}

export async function createZenbotFigure(options = {}) {
  const {
    baseUrl = '/characters/zenbot/',
    calibration: initialCalibration = { x: 0, y: 0, scale: 1 },
    calibrate = false,
    onError = () => {},
  } = options;

  const doc = options.document ?? globalThis.document;
  if (!doc) throw new Error('createZenbotFigure requires a DOM document');
  const raw = options.manifest ?? await fetch(joinUrl(baseUrl, 'manifest.json')).then(response => {
    if (!response.ok) throw new Error('Cannot load Zenbot sprites');
    return response.json();
  });
  const manifest = validateZenbotManifest(raw);
  const motionPreference = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const host = doc.defaultView ?? globalThis;
  const uid = 'zenbot-skin-filter-' + ++serial;
  const reduced = () => options.reducedMotion ?? motionPreference?.matches ?? false;
  let calibration = normalizeCalibration(initialCalibration);
  let appliedGuide = null;

  const root = svgNode(doc, 'g', { class: 'zenbot-figure', 'aria-hidden': 'true' });
  const calibrationGroup = svgNode(doc, 'g', { class: 'zenbot-calibration-root' });
  const spriteGroup = svgNode(doc, 'g', { class: 'zenbot-sprite-motion' });
  const layerA = createLayer(doc, 'zenbot-layer zenbot-layer-a');
  const layerB = createLayer(doc, 'zenbot-layer zenbot-layer-b');
  const guide = createGuide(doc, manifest);
  spriteGroup.append(layerA.element, layerB.element);
  calibrationGroup.append(spriteGroup, guide);
  root.append(calibrationGroup);

  const cache = new Map();
  const defs = svgNode(doc, 'defs');
  root.append(defs);
  const filter = svgNode(doc, 'filter', { id:uid, 'color-interpolation-filters':'sRGB' });
  const matrix = svgNode(doc, 'feColorMatrix', { type:'matrix', in:'SourceGraphic', result:'palette' });
  // Limit the recolouring to cool pigments. Preserve warm cheeks, black ink and whites.
  filter.append(matrix,
    svgNode(doc, 'feColorMatrix', { in:'SourceGraphic', type:'matrix', result:'cool',
      values:'0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -6 0 6 0 0' }),
    svgNode(doc, 'feComposite', { in:'palette', in2:'cool', operator:'in', result:'colour' }),
    svgNode(doc, 'feComposite', { in:'SourceGraphic', in2:'cool', operator:'out', result:'original' }),
    svgNode(doc, 'feComposite', { in:'colour', in2:'original', operator:'arithmetic', k2:1, k3:1 }));
  defs.append(filter);

  const overlay = svgNode(doc, 'g', {class:'zenbot-face-overlay','pointer-events':'none'});
  const { centerX, feetY, logoHeight, referenceCanvas } = manifest.drawing;
  const scale = logoHeight / referenceCanvas[1];
  const standingTransform = `translate(${centerX - scale * referenceCanvas[0]/2} ${feetY-logoHeight}) scale(${scale})`;
  // On equal-width canvases the seated eyes are 4px right and 18px lower.
  // Both layers are anchored at the feet, so account for the shorter sit.png.
  const seatHeight = 1312 * referenceCanvas[0] / 1199;
  const seatTransform = `translate(${centerX - scale * (referenceCanvas[0]/2 - 4)} ${feetY - scale * (seatHeight - 18)}) scale(${scale})`;
  spriteGroup.append(overlay);
  const gradient = svgNode(doc, 'radialGradient', {id:uid+'-fade'});
  gradient.append(svgNode(doc,'stop',{offset:'.74','stop-color':'white'}),
    svgNode(doc,'stop',{offset:'1','stop-color':'white','stop-opacity':0}));
  defs.append(gradient);
  function patch(name, ellipses) {
    const id = uid + '-' + name;
    const mask = svgNode(doc,'mask',{id,maskUnits:'userSpaceOnUse',x:0,y:0,width:1117,height:1409});
    for (const [cx,cy,rx,ry] of ellipses) {
      mask.append(svgNode(doc,'ellipse',{cx,cy,rx,ry,fill:'url(#'+uid+'-fade)'}));
    }
    defs.append(mask);
    const image = svgNode(doc,'image',{width:1117,height:1409,opacity:0,mask:'url(#'+id+')'});
    overlay.append(image);
    return image;
  }
  const seatedFace = patch('sit-face',[[636,510,254,146]]);
  const eyes = patch('eyes',[[532,498,102,85],[736,498,82,84]]);
  const mouth = patch('mouth',[[644,573,53,41]]);
  let skin, disposed = false, draws = 0, idle = null, active = layerA, other = layerB;
  let currentKey, started = 0, previousFacing, turnStart = -Infinity, fadeStart = -Infinity, snapStart = -Infinity;
  let blinkAt = 0, doubleBlink = false, transitionMode = 'direct', diagnostics = {};
  const missing = new Set();
  const failedFrames = new Set();
  const idleApi = host.requestIdleCallback && host.cancelIdleCallback;

  function source(file) {
    const variant = skin.dir && skin.dir + '/' + file;
    return joinUrl(baseUrl, variant && !missing.has(variant) ? variant : file);
  }

  function load(file) {
    if (disposed) return Promise.reject(new Error('Sprite disposed'));
    const url = source(file);
    const hit = cache.get(url);
    if (hit) {
      cache.delete(url);
      cache.set(url, hit);
      return hit.promise;
    }
    const img = doc.createElement('img');
    img.decoding = 'async';
    const dir = skin.dir;
    const entry = { img, url };
    cache.set(url, entry);
    img.src = url;
    entry.promise = img.decode().then(() => {
      entry.width = img.naturalWidth;
      entry.height = img.naturalHeight;
      entry.ready = true;
      // Only evict decoded, off-stage images. Removing src during decode
      // aborts the request and would mark a valid frame permanently failed.
      if (cache.size > IMAGE_CACHE_LIMIT) {
        for (const [key, item] of cache) {
          if (!item.ready || key === active.url || key === other.url) continue;
          item.img.removeAttribute('src');
          cache.delete(key);
          if (cache.size <= IMAGE_CACHE_LIMIT) break;
        }
      }
      return entry;
    }).catch(error => {
      cache.delete(url);
      if (disposed) return null;
      if (dir && url !== joinUrl(baseUrl,file)) {
        missing.add(dir + '/' + file);
        return load(file);
      }
      failedFrames.add(url);
      throw error;
    });
    return entry.promise;
  }

  function warm(file) {
    if (file && !cache.has(source(file)) && !failedFrames.has(source(file))) void load(file).catch(error => { if (!disposed) onError(error); });
  }

  function setSkin(id) {
    const next = resolveZenbotSpriteSkin(id, manifest);
    if (!next || disposed) return false;
    skin = next;
    for (const [node, key] of [[eyes,'sleepy'],[mouth,'happy']]) {
      const file = manifest.expressions[key]?.file;
      if (file) void load(file).then(entry => {
        if (!disposed && skin === next && entry) setAttr(node,'href',entry.url);
      }).catch(error => { if (!disposed) onError(error); });
    }
    applyFilter();
    return true;
  }

  function applyFilter() {
    if (skin.filterMatrix && !(skin.dir && active.url?.startsWith(joinUrl(baseUrl,skin.dir + '/')))) {
      setAttr(matrix,'values',skin.filterMatrix.join(' '));
      setAttr(spriteGroup,'filter','url(#'+uid+')');
    } else spriteGroup.removeAttribute('filter');
  }

  function configureLayer(layer, asset, entry) {
    const { centerX, feetY, logoHeight, referenceCanvas } = manifest.drawing;
    const logoWidth = logoHeight * (referenceCanvas[0] / referenceCanvas[1]);
    const scale = (logoWidth / entry.width) * (asset.scale ?? 1);
    const width = entry.width * scale;
    const height = entry.height * scale;
    const x = centerX - width / 2 + (asset.offsetX ?? 0);
    const y = feetY - height + (asset.offsetY ?? 0);

    setAttr(layer.viewport, 'x', x.toFixed(3));
    setAttr(layer.viewport, 'y', y.toFixed(3));
    setAttr(layer.viewport, 'width', width.toFixed(3));
    setAttr(layer.viewport, 'height', height.toFixed(3));
    setAttr(layer.viewport, 'viewBox', `0 0 ${entry.width} ${entry.height}`);
    setAttr(layer.image, 'x', 0);
    setAttr(layer.image, 'y', 0);
    setAttr(layer.image, 'width', entry.width);
    setAttr(layer.image, 'height', entry.height);
    setAttr(layer.image, 'href', entry.url);
    layer.url = entry.url;
    layer.asset = asset;
  }

  function calibratedPoint(x, y) {
    return [
      manifest.drawing.centerX + calibration.x + (x - manifest.drawing.centerX) * calibration.scale,
      manifest.drawing.feetY + calibration.y + (y - manifest.drawing.feetY) * calibration.scale,
    ];
  }

  function updateGuide() {
    const visible = !!calibrate;
    if (appliedGuide === visible) return;
    appliedGuide = visible;
    setAttr(guide, 'display', visible ? 'inline' : 'none');
  }

  function updateCalibrationTransform() {
    const { centerX, feetY } = manifest.drawing;
    setAttr(
      calibrationGroup,
      'transform',
      `translate(${calibration.x} ${calibration.y}) translate(${centerX} ${feetY}) scale(${calibration.scale}) translate(${-centerX} ${-feetY})`,
    );
  }
  function show(asset, entry, kind, id, t) {
    if (active.url === entry.url) return;
    const previous = active;
    active = other;
    other = previous;
    configureLayer(active, asset, entry);
    active.kind = kind;
    active.id = id;
    const changed = other.url && (kind !== other.kind || id !== other.id);
    const fade = changed && !reduced() && kind === 'expression' && other.kind === kind && manifest.timing.crossfadeMs;
    const drawnGesture = [id, other.id].some(key => key === 'shake' || key?.startsWith('sit-'));
    const snap = changed && !drawnGesture && !fade && !reduced() && (kind === 'motion' || other.kind === 'motion') && manifest.timing.poseSnapMs;
    transitionMode = fade ? 'crossfade' : snap ? 'snap' : 'direct';
    snapStart = snap ? t : -Infinity;
    fadeStart = fade ? t : -Infinity;
    setAttr(active.element, 'opacity', fade ? 0 : 1);
    setAttr(other.element, 'opacity', fade ? 1 : 0);
    applyFilter();
  }

  function draw(petG, face, frame = {}) {
    if (disposed) return;
    if (root.parentNode !== petG) petG.append(root);
    updateCalibrationTransform();
    updateGuide();
    const t = finiteOr(frame.t, 0);
    const facing = Math.sign(frame.facing) || previousFacing;
    if (previousFacing && facing !== previousFacing && !frame.interaction) turnStart = t;
    previousFacing = facing;
    const turn = clamp((t-turnStart) / Math.max(.001,manifest.timing.turnMs/1000), 0, 1);
    const faceName = frame.face ?? face;
    const resting = frame.mode === 'sit' && faceName === 'content';
    const pose = spritePose({...frame, face:resting ? 'neutral' : faceName}, turn < 1, manifest.expressionAliases);
    // Kit mirrors its parent group through zero. The authored turn already
    // contains the perspective change, so keep only the sign of that mirror.
    const width = Math.abs(frame.facing);
    const mirrored = !pose.seated && !frame.interaction && width > 0 && width < 1 &&
      manifest.motions.turn?.frames?.length > 1 && (!pose.motion || manifest.motions[pose.motion]?.frames?.length > 1);
    const facingScale = mirrored ? 1 / Math.max(.001, width) : 1;
    // The kit also squashes a takeoff. For a drawn flap, keep the feet
    // anchored and preserve area while limiting the extra aspect change.
    let aspect = 1;
    if (!frame.interaction && pose.motion === 'flap' && manifest.motions.flap?.frames?.length > 1) {
      const transforms = petG.transform?.baseVal;
      for (let i = 0; i < transforms?.numberOfItems; i++) {
        const item = transforms.getItem(i);
        if (item.type !== item.SVG_TRANSFORM_SCALE) continue;
        const ratio = Math.abs(item.matrix.a * facingScale / item.matrix.d);
        if (Number.isFinite(ratio) && ratio > 0) aspect = Math.sqrt(clamp(ratio, .95, 1.08) / ratio);
        break;
      }
    }
    if (facingScale !== 1 || aspect !== 1) {
      setAttr(root, 'transform', `translate(${centerX} ${feetY}) scale(${facingScale * aspect} ${1 / aspect}) translate(${-centerX} ${-feetY})`);
    } else {
      root.removeAttribute('transform');
    }
    const kind = manifest.motions[pose.motion] ? 'motion' : 'expression';
    const id = kind === 'motion' ? pose.motion :
      manifest.expressions[pose.expression] ? pose.expression : manifest.defaultExpression;
    const asset = kind === 'motion' ? manifest.motions[id] : manifest.expressions[id];
    const key = kind + ':' + id;
    if (key !== currentKey) { currentKey = key; started = t; }
    const frames = asset.frames ?? [asset.file];
    const n = selectSpriteFrameIndex(id, asset, frame, turn, t - started);
    const url = source(frames[n]);
    let entry = cache.get(url);
    if (!entry?.ready) {
      warm(frames[n]);
      if (failedFrames.has(url) && stills.has(id)) entry = cache.get(source(stills.get(id)));
    }
    if (entry?.ready) show(asset, entry, kind, id, t);
    if (frames.length > 1) warm(frames[n+1] ?? (asset.loop ? frames[0] : null));

    const progress = (start, ms) => !ms || reduced() ? 1 : clamp((t-start)*1000/ms, 0, 1);
    const fade = progress(fadeStart, manifest.timing.crossfadeMs);
    const snap = progress(snapStart, manifest.timing.poseSnapMs);
    setAttr(active.element,'opacity',fade);
    setAttr(other.element,'opacity',1-fade);
    const transform = spriteTransform({ ...frame, t }, pose, turn, snap === 1 ? 0 : Math.sin(Math.PI * snap),
      reduced(), { multiFrame: frames.length > 1 });
    const { tx, ty, a } = transform;
    // Ground gestures may overscale the drawing. In flight the ribbon needs
    // the clearance above the standard canvas, while the feet stay anchored.
    const fit = frame.interaction?.kind === 'air' ? 1 / Math.max(1, active.asset.scale ?? 1) : 1;
    const sx = transform.sx * fit, sy = transform.sy * fit;
    setAttr(spriteGroup, 'transform', `translate(${centerX+tx} ${feetY+ty}) rotate(${a}) scale(${sx} ${sy}) translate(${-centerX} ${-feetY})`);
    if (!blinkAt || t > blinkAt + .11) {
      doubleBlink = Boolean(blinkAt && !doubleBlink && Math.random() < .2);
      blinkAt = t + (doubleBlink ? .09 : 2.4 + Math.random()*2.8);
    }
    const onSeat = active.id === 'sit' && id === 'sit' && !frame.gesture;
    setAttr(overlay, 'transform', onSeat ? seatTransform : standingTransform);
    const faceFile = onSeat && pose.expression !== 'neutral' && manifest.expressions[pose.expression]?.file;
    if (faceFile) warm(faceFile);
    const faceEntry = faceFile && cache.get(source(faceFile));
    const seatedOverlay = Boolean(faceEntry?.ready);
    if (seatedOverlay) setAttr(seatedFace, 'href', faceEntry.url);
    setAttr(seatedFace, 'opacity', seatedOverlay ? 1 : 0);
    const seatedExpression = onSeat ? (seatedOverlay ? pose.expression : 'neutral') : null;
    const aligned = (onSeat || (kind === 'expression' && active.kind === kind && fade === 1 && !active.asset.frames)) &&
      !reduced() && !['sleepy','wink','cry','happy','love'].includes(seatedExpression ?? active.id);
    const blink = aligned ? Math.max(frame.eyeClose || 0, frame.blink || 0,
      Math.sin(Math.PI * clamp((t-blinkAt)/.11,0,1))) : 0;
    const talk = aligned ? clamp(frame.talk || 0,0,1) * (.68 + .32*Math.sin(t*26)) : 0;
    setAttr(eyes,'opacity',blink);
    setAttr(mouth,'opacity',talk);
    draws++;
    diagnostics = { ...pose, seatedExpression, seatedOverlay, turning:turn < 1, sx, sy, tilt:a, frameIndex:n, blink, talk, transitionMode,
      activeFrames:fade > 0 && fade < 1 ? 2 : 1, activeKind:active.kind, activeId:active.id, file:active.url };
  }

  function groupTilt(mode, tilt, lean) {
    if (mode === 'run') return tilt + lean * 0.35;
    if (mode === 'walk') return tilt + lean * 0.5;
    if (mode === 'dance') return manifest.motions.dance?.frames?.length > 1 ? 0 : tilt * .75;
    return tilt + lean;
  }

  function preloadWord(word) {
    const asset = manifest.motions[word] ?? manifest.expressions[word];
    if (!asset) return Promise.reject(new Error('Unknown sprite: ' + word));
    return Promise.all((asset.frames ?? [asset.file]).map(load));
  }

  function setCalibration(next = {}) {
    calibration = normalizeCalibration({
      x: next.x == null ? calibration.x : next.x,
      y: next.y == null ? calibration.y : next.y,
      scale: next.scale == null ? calibration.scale : next.scale,
    });
    updateCalibrationTransform();
    return { ...calibration };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (idle !== null) {
      if (idleApi) host.cancelIdleCallback(idle);
      else host.clearTimeout(idle);
      idle = null;
    }
    for (const entry of cache.values()) entry.img.removeAttribute('src');
    cache.clear();
    for (const node of [seatedFace,eyes,mouth,active.image,other.image]) node.removeAttribute('href');
    root.remove();
  }

  if (!setSkin(options.skin)) setSkin('aurora');
  const first = manifest.expressions[manifest.defaultExpression];
  try {
    show(first, await load(first.frames?.[0] ?? first.file), 'expression', manifest.defaultExpression, 0);
  } catch (error) {
    dispose();
    throw error;
  }
  const priority = manifest.timing.preload.flatMap(key => {
    const [kind, id] = key.split(':');
    const asset = kind === 'motion' ? manifest.motions[id] : manifest.expressions[id];
    return asset.frames ?? [asset.file];
  });
  // The first frame now occupies 'file'. Keep the original stills warm
  // as well, so a missing frame can fall back to the same pose.
  const stills = new Map();
  for (const id of ['walk', 'run', 'turn', 'dance', 'flap', 'shake']) {
    if (manifest.motions[id]?.file === 'motions/' + id + '-0.png') stills.set(id, 'motions/' + id + '.png');
  }
  const queue = [...new Set([...priority, ...listZenbotAssets(manifest), ...stills.values()])];
  function schedule() {
    if (!queue.length || disposed) return;
    const batch = () => {
      idle = null;
      if (disposed) return;
      for (const file of queue.splice(0, 3)) warm(file);
      schedule();
    };
    idle = idleApi ? host.requestIdleCallback(batch, { timeout:300 }) : host.setTimeout(batch,80);
  }
  schedule();
  return {
    renderer:'sprite', draw, groupTilt, setSkin,
    get skin() { return skin.id; },
    get skinMeta() { return {...skin}; },
    get eye() { return skin.eye; },
    get stats() {
      return { renderer:'sprite', draws, cachedImages:cache.size,
        decodedImages:[...cache.values()].filter(entry => entry.ready).length,
        pendingIdle:idle !== null, skin:skin.id,
        filtered:!!spriteGroup.getAttribute('filter'), ...diagnostics };
    },
    get anchors() { return { bubble: calibratedPoint(...manifest.defaults.bubbleAnchor) }; },
    get extent() {
      const [x0, y0, x1, y1] = manifest.defaults.extent;
      const points = [
        calibratedPoint(x0, y0),
        calibratedPoint(x1, y0),
        calibratedPoint(x0, y1),
        calibratedPoint(x1, y1),
      ];
      return [
        Math.min(...points.map((point) => point[0])),
        Math.min(...points.map((point) => point[1])),
        Math.max(...points.map((point) => point[0])),
        Math.max(...points.map((point) => point[1])),
      ];
    },
    get hits() {
      const [x, y, radius] = manifest.defaults.hit;
      return [[...calibratedPoint(x, y), radius * calibration.scale]];
    },
    get gestures() { return [...ZENBOT_GESTURES]; },
    get particles() { return { ...ZENBOT_PARTICLES }; },
    get accent() { return skin.accent; },
    get calibration() { return { ...calibration }; },
    get colors() {
      return {
        get z() { return skin.accent; },
      };
    },
    get words() {
      return [
        ...Object.keys(manifest.expressions),
        ...Object.keys(manifest.motions),
      ];
    },
    preloadWord,
    setCalibration,
    dispose,
    /** @internal exposed for diagnostics only */
    get manifest() { return copyJson(manifest); },
  };
}
