(() => {
  'use strict';
  const button = document.getElementById('install-admin-app');
  if (!button) return;

  let installPrompt = null;
  const originalLabel = button.textContent.trim();

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
    button.disabled = false;
    button.setAttribute('aria-label', 'Install EFoot KING Admin app');
  });

  button.addEventListener('click', async () => {
    if (!installPrompt) {
      window.alert('To install: open this page in Chrome, tap the ⋮ menu, then choose “Install app” or “Add to Home screen”. If that option is missing, use Chrome and open this page directly over the internet.');
      return;
    }

    const prompt = installPrompt;
    installPrompt = null;
    try {
      await prompt.prompt();
      await prompt.userChoice;
    } catch (error) {
      console.error('Admin app installation prompt failed:', error);
      window.alert('The install prompt could not open. Please use Chrome menu ⋮ → Install app.');
    }
  });

  window.addEventListener('appinstalled', () => {
    button.textContent = '✓ APP INSTALLED';
    button.disabled = true;
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch((error) => {
        console.warn('Service worker registration failed:', error);
      });
    });
  }

  button.title = 'Install the EFoot KING Admin app on this device';
  button.setAttribute('aria-label', originalLabel || 'Install admin app');
})();
