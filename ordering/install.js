// Installation is available before authentication and does not request notification permission.
(() => {
  const button = document.getElementById('ccx-install');
  let installPrompt;
  window.addEventListener('beforeinstallprompt', event => {
    if (matchMedia('(display-mode: standalone)').matches) return;
    event.preventDefault();
    installPrompt = event;
    window.ccxInstallAvailable = true;button.hidden = false;
  });
  button.addEventListener('click', async () => {
    const prompt = installPrompt;
    if (!prompt) return;
    installPrompt = null;
    window.ccxInstallAvailable = false;button.hidden = true;
    try { await prompt.prompt(); }
    catch { /* The browser can withdraw its installation prompt. */ }
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    window.ccxInstallAvailable = false;button.hidden = true;
  });
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./phone-service.js').catch(() => {});
  }
})();

// Ask once per installed site. A refusal or missing API never blocks startup.
if (matchMedia('(display-mode: standalone)').matches || navigator.standalone===true) {
 Promise.resolve().then(async()=>{
  if(!navigator.storage?.persist || localStorage.getItem('ccx-persistence-asked'))return;
  localStorage.setItem('ccx-persistence-asked','1');
  if(!await navigator.storage.persisted())await navigator.storage.persist();
 }).catch(()=>{});
}
