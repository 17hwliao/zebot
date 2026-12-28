const DAY = 86400000;

export function computeMetDays(firstMetAt, nowMs = Date.now()) {
  if (!firstMetAt) return 1;
  // Compare calendar dates, independent of DST and the time of the first launch.
  const localDay = date => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const days = (localDay(new Date(nowMs)) - localDay(new Date(firstMetAt))) / DAY;
  return Number.isFinite(days) ? Math.max(1, days + 1) : 1;
}

export function sanitizeGlanceText(raw, maxChars = 12) {
  if (typeof raw !== 'string') return '';
  const clean = raw.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069"'“”‘’「」『』\x60]/gu, '')
    .replace(/\s+/gu, ' ').trim();
  return Array.from(clean).slice(0, Math.max(0, maxChars)).join('').replace(/[.,!?;:，。！？；：、…\s]+$/u, '');
}

export function createParachuteTagRegistry({ now = Date.now, rng = Math.random } = {}) {
  const providers = new Map();
  let previous;
  function register({ id, badge, weight = 1, enabled = () => true, resolve }) {
    if (typeof id !== 'string' || !id.trim() || typeof resolve !== 'function' ||
        typeof enabled !== 'function' || !Number.isFinite(weight) || weight <= 0) {
      throw new TypeError('无效的降落伞字段');
    }
    providers.set(id, { id, badge: sanitizeGlanceText(badge, 3), weight, enabled, resolve });
  }

  function pick(ctx = {}) {
    const context = { nowMs: now(), ...ctx };
    const candidates = [];
    for (const provider of providers.values()) {
      try {
        if (!provider.enabled(context)) continue;
        const text = sanitizeGlanceText(provider.resolve(context));
        if (text) candidates.push({ providerId: provider.id, badge: provider.badge, text, weight: provider.weight });
      } catch {
        // One unavailable extension must not interrupt the animation loop.
      }
    }
    const fresh = candidates.filter(c => c.providerId !== previous?.providerId && c.text !== previous?.text);
    const pool = fresh.length ? fresh : candidates;
    if (!pool.length) return null;
    let draw = rng() * pool.reduce((sum, item) => sum + item.weight, 0);
    const preferred = candidates.find(item => item.providerId === ctx.preferredId);
    const { providerId, badge, text } = preferred ?? pool.find(item => (draw -= item.weight) < 0) ?? pool.at(-1);
    previous = { providerId, text };
    return { providerId, badge, text };
  }

  return { register, unregister: id => providers.delete(id), list: () => [...providers.keys()], pick };
}

export function createDefaultParachuteRegistry(options) {
  const registry = createParachuteTagRegistry(options);
  registry.register({
    id: 'met-days', badge: '相识', weight: 2.2,
    resolve: c => '相识第 ' + computeMetDays(c.firstMetAt, c.nowMs) + ' 天',
  });
  registry.register({
    id: 'screen-glance', badge: '正在看', weight: 3,
    enabled: c => c.screenGlanceEnabled !== false && c.apiReady !== false &&
      c.nowMs >= c.screenGlanceAt && c.nowMs - c.screenGlanceAt < 45000,
    resolve: c => c.screenGlanceText,
  });
  registry.register({
    id: 'workspace-activity', badge: '此刻', weight: 2,
    enabled: c => Boolean(c.workspaceName?.trim()), resolve: c => '陪你看 ' + c.workspaceName.trim(),
  });
  registry.register({
    id: 'time-vibe', badge: '时段', weight: 1.4,
    resolve({ nowMs }) {
      const hour = new Date(nowMs).getHours();
      if (hour < 6 || hour >= 23) return '夜深了，歇一会儿';
      if (hour < 12) return '早安，一起开工';
      return hour < 18 ? '下午专注陪伴' : '今晚也陪着你';
    },
  });
  registry.register({ id: 'pet-mood', badge: '状态', weight: 1.2, resolve: () => '轻飘飘降落中' });
  return registry;
}
