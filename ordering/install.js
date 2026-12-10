// Installation is available before authentication and does not request notification permission.
(() => {
  const button = document.getElementById('ccx-install');
  let installPrompt;
  window.addEventListener('beforeinstallprompt', event => {
    if (matchMedia('(display-mode: standalone)').matches) return;
    event.preventDefault();
    installPrompt = event;
    button.hidden = false;
  });
  button.addEventListener('click', async () => {
    const prompt = installPrompt;
    if (!prompt) return;
    installPrompt = null;
    button.hidden = true;
    try { await prompt.prompt(); }
    catch { /* The browser can withdraw its installation prompt. */ }
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    button.hidden = true;
  });
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./phone-service.js').catch(() => {});
  }
})();
