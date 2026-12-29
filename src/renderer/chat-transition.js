export function createTransition(root) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let running = false;
  return async function transition(swap, focus) {
    if (running) return;
    running = true;
    let animation, timer;
    try {
      const animate = !motion.matches;
      if (animate) root.inert = true;
      swap();
      const active = root.querySelector('.view:not([hidden])');
      if (animate && active?.animate) {
        animation = active.animate([
          { opacity: .25, transform: 'translateY(4px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ], { duration: 110, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
        const timeout = new Promise(resolve => { timer = setTimeout(resolve, 180); });
        await Promise.race([animation.finished, timeout]).catch(error => {
          if (error.name !== 'AbortError') throw error;
        });
      }
    } finally {
      clearTimeout(timer);
      animation?.cancel();
      root.inert = false;
      running = false;
    }
    focus();
  };
}
