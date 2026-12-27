const key = 'zenbot.chat.muted';

export function installButtonSound(toggle, persist) {
  const controller = new AbortController();
  const options = { signal: controller.signal, capture: true };
  let audio, muted = false, touched = false, lastHover = -Infinity;
  try { muted = localStorage.getItem(key) === 'true'; } catch {}

  function display() {
    toggle.setAttribute('aria-pressed', String(muted));
    toggle.title = muted ? '开启按钮音效' : '关闭按钮音效';
    toggle.setAttribute('aria-label', toggle.title);
    try { localStorage.setItem(key, String(muted)); } catch {}
  }
  function unlock(event) {
    if (!event.isTrusted || document.hidden || muted || !window.AudioContext) return;
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume().catch(() => {});
  }
  function cardHover(event) {
    const button = event.target.closest?.('button, summary, [role="button"]');
    if (!audio || muted || document.hidden || !button?.getClientRects().length ||
        button.closest(':disabled, [hidden], [inert], [aria-disabled="true"], [aria-busy="true"]')) return;
    if (event.type === 'pointerover') {
      if (event.pointerType === 'touch' || button.contains(event.relatedTarget) || performance.now() - lastHover < 90) return;
      lastHover = performance.now();
    }
    const t = audio.currentTime;
    const tone = audio.createOscillator(), gain = audio.createGain();
    tone.type = 'sine';
    tone.frequency.setValueAtTime(1100, t);
    tone.frequency.exponentialRampToValueAtTime(500, t + .018);
    gain.gain.setValueAtTime(.12, t);
    gain.gain.exponentialRampToValueAtTime(.001, t + .018);
    tone.connect(gain).connect(audio.destination);
    tone.start(t);
    tone.stop(t + .023);
  }
  display();
  toggle.addEventListener('click', event => {
    touched = true;
    muted = !muted;
    display();
    unlock(event);
    persist(muted);
  }, options);
  document.addEventListener('pointerdown', unlock, options);
  document.addEventListener('keydown', unlock, options);
  document.addEventListener('pointerover', cardHover, options);
  document.addEventListener('click', cardHover, options);
  window.addEventListener('pagehide', () => {
    controller.abort();
    void audio?.close();
  }, { once: true });
  return saved => {
    if (!touched && typeof saved === 'boolean') { muted = saved; display(); }
  };
}
