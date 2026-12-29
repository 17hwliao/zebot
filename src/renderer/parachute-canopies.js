// Pure theme definitions. Expressions and ornaments can be mixed independently.
export const PARACHUTE_CANOPIES = Object.freeze([
  { id: 'zenbot-smile', label: '极光萌宠微笑伞', face: 'smile', ornament: 'bow',
    top: '#ffffff', mid: '#bfeaff', rim: '#c8baff', accent: '#4866c6', iris: '#3f94ef' },
  { id: 'neko-wink', label: '元气猫耳 Wink 伞', face: 'wink', ornament: 'cat',
    top: '#fffdf2', mid: '#ffe2d4', rim: '#ff9fb1', accent: '#b64868', iris: '#6783fa' },
  { id: 'starry-sparkle', label: '星梦星星眼伞', face: 'sparkle', ornament: 'moon',
    top: '#88cbff', mid: '#ced0ff', rim: '#ad83ed', accent: '#6749b1', iris: '#9861e9' },
  { id: 'sakura-shy', label: '樱花害羞甜心伞', face: 'shy', ornament: 'blossoms',
    top: '#fff9df', mid: '#ffebf0', rim: '#f7a6d3', accent: '#ad416d', iris: '#b55783' },
  { id: 'bunny-cozy', label: '软绵兔耳云朵伞', face: 'cozy', ornament: 'bunny',
    top: '#fff2b5', mid: '#e1fff0', rim: '#90e4ed', accent: '#237987', iris: '#43bca7' },
].map(Object.freeze));

export function createParachuteCanopyRegistry({ rng = Math.random, canopies = PARACHUTE_CANOPIES } = {}) {
  const themes = new Map();
  let previous;

  function register(theme) {
    if (typeof theme?.id !== 'string' || !theme.id.trim() ||
        typeof theme.label !== 'string' || !theme.label.trim() ||
        !PARACHUTE_CANOPIES.some(c => c.face === theme.face) ||
        !PARACHUTE_CANOPIES.some(c => c.ornament === theme.ornament) ||
        !['top', 'mid', 'rim', 'accent', 'iris'].every(k => /^#[\da-f]{6}$/i.test(theme[k]))) {
      throw new TypeError('无效的降落伞主题');
    }
    themes.set(theme.id, Object.freeze({ ...theme }));
  }
  for (const theme of canopies) register(theme);

  function pick(id) {
    const ids = [...themes.keys()].filter(key => key !== previous || themes.size === 1);
    const theme = themes.get(id ?? ids[Math.floor(rng() * ids.length)]);
    if (!theme) return null;
    previous = theme.id;
    return theme;
  }

  return { register, unregister: id => themes.delete(id), list: () => [...themes.keys()], pick };
}
