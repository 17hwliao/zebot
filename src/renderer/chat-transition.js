const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export function createTransition(root, mask) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const cells = Array.from({ length: 160 }, (_, i) => {
    const cell = document.createElement('i');
    mask.append(cell);
    return { cell, delay: (i % 16 + Math.floor(i / 16)) * 4 };
  });
  let running = false;
  async function phase(cover) {
    mask.dataset.phase = cover ? 'cover' : 'reveal';
    const animations = cells.map(({ cell, delay }) => cell.animate(
      { opacity: cover ? [0, 1] : [1, 0], transform: cover ? ['scale(.1)', 'scale(1.04)'] : ['scale(1.04)', 'scale(.1)'] },
      { duration: 100, delay: cover ? delay : 96 - delay, fill: 'both', easing: 'steps(4, end)' },
    ));
    let timer;
    try {
      const fallback = new Promise(resolve => { timer = setTimeout(resolve, 320); });
      await Promise.race([Promise.all(animations.map(item => item.finished)), fallback]);
    } finally {
      clearTimeout(timer);
      mask.classList.toggle('covered', cover);
      for (const item of animations) item.cancel();
    }
  }
  return async function transition(swap, focus) {
    if (running) return;
    if (motion.matches) { swap(); focus(); return; }
    running = true;
    root.inert = true;
    mask.hidden = false;
    try {
      await phase(true);
      swap();
      await wait(24);
      await phase(false);
    } finally {
      mask.hidden = true;
      mask.classList.remove('covered');
      delete mask.dataset.phase;
      root.inert = false;
      running = false;
    }
    focus();
  };
}
