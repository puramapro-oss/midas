// Native Safari background capture reports visibility=hidden and suspends rAF.
// Fixture-only scheduler to render final states. NOT an animation/performance proof.
if (document.visibilityState === 'hidden') {
  window.requestAnimationFrame = callback => window.setTimeout(() => callback(performance.now()), 16);
  window.cancelAnimationFrame = id => window.clearTimeout(id);
  document.documentElement.dataset.t7BackgroundScheduler = 'timer';
}
void import('./view');
