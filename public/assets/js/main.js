import { App } from './app.js';

const fatal = document.getElementById('fatal-error');
const fatalMessage = document.getElementById('fatal-message');

function showFatal(error) {
  console.error(error);
  if (fatalMessage) fatalMessage.textContent = error && error.message ? error.message : String(error);
  if (fatal) fatal.classList.remove('hidden');
  const boot = document.getElementById('boot-screen');
  if (boot) boot.classList.add('hidden');
}

function boot() {
  try {
    const app = new App();
    window.MCWEB_APP = app;
    document.addEventListener('pointerdown', () => app.audio.ensure(), { once: true });
    app.boot().catch(showFatal);
  } catch (error) {
    showFatal(error);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}

window.addEventListener('error', (event) => {
  if (event.error && !window.MCWEB_APP) showFatal(event.error);
});
window.addEventListener('unhandledrejection', (event) => {
  if (!window.MCWEB_APP) showFatal(event.reason);
});
