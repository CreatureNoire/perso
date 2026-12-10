/* Opening animation and presentation-only controls. Data changes live in app.js. */
(() => {
  const request = new URLSearchParams(location.search).get('saisie');
  let pendingShortcut = ['facture', 'budget'].includes(request) ? request : '';

  let installPrompt;
  const isAppleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  function updateInstallButtons() {
    const installed = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    document.querySelectorAll('[data-install]').forEach(button => {
      button.hidden = installed || (!installPrompt && !isAppleMobile);
    });
  }
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    updateInstallButtons();
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    document.querySelectorAll('[data-install]').forEach(button => { button.hidden = true; });
  });
  async function installApp() {
    if (installPrompt) {
      const current = installPrompt;
      installPrompt = null;
      try { await current.prompt(); }
      finally { updateInstallButtons(); }
    } else if (isAppleMobile) {
      document.getElementById('install-dialog').showModal();
    }
  }

  function openQuickEntry(target) {
    const dialog = document.getElementById('quick-dialog');
    if (!dialog || dialog.open || !document.getElementById('app-content')?.getClientRects().length) return;
    if (target) document.getElementById('quick-target').value = target;
    document.getElementById('quick-status').textContent = '';
    dialog.showModal();
    // Keep the mobile keyboard closed until the user chooses a field.
    document.getElementById('quick-target').focus();
  }

  function consumeShortcut() {
    if (!pendingShortcut || !document.getElementById('app-content')?.getClientRects().length) return;
    openQuickEntry(pendingShortcut);
    if (!document.getElementById('quick-dialog')?.open) return;
    pendingShortcut = '';
    const url = new URL(location.href);
    url.searchParams.delete('saisie');
    history.replaceState(history.state, '', url);
  }

  document.addEventListener('accounts:session', event => {
    updateInstallButtons();
    if (event.detail.authenticated) consumeShortcut();
  });

  document.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button?.hasAttribute('data-install')) installApp();
    if (button?.hasAttribute('data-password-toggle')) {
      const field = document.getElementById('login-password');
      const revealing = field.type === 'password';
      field.type = revealing ? 'text' : 'password';
      button.setAttribute('aria-pressed', String(revealing));
      button.setAttribute('aria-label', revealing ? 'Masquer le mot de passe' : 'Afficher le mot de passe');
    }
    if (button?.matches('[data-quick-open], [data-quick-preset]')) openQuickEntry(button.dataset.quickPreset);
    if (button?.hasAttribute('data-quick-close')) button.closest('dialog')?.close();
  });

  function playOpening() {
    const gsap = window.gsap;
    if (!gsap || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    try {
      if (sessionStorage.getItem('adeux-intro-seen')) return;
      sessionStorage.setItem('adeux-intro-seen', '1');
    } catch { /* An unavailable session store only affects repeat playback. */ }

    const intro = document.createElement('div');
    intro.className = 'opening';
    intro.setAttribute('aria-hidden', 'true');
    intro.innerHTML = '<div class="opening-mark"><i></i><i></i></div><span>à deux.</span>';
    document.body.append(intro);
    const cleanup = () => intro.remove();
    gsap.timeline({ defaults: { ease: 'power3.out' }, onComplete: cleanup, onInterrupt: cleanup })
      .from(intro.querySelectorAll('i')[0], { x: -40, rotate: -65, opacity: 0, duration: .39 }, 0)
      .from(intro.querySelectorAll('i')[1], { x: 40, rotate: 65, opacity: 0, duration: .39 }, 0)
      .from(intro.querySelector('span'), { y: 8, opacity: 0, duration: .3 }, .13)
      .to(intro, { opacity: 0, duration: .25 }, .52);
  }

  function start() {
    updateInstallButtons();
    consumeShortcut();
    playOpening();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();

  if ('serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {
        // Regular browser sessions remain usable without offline installation.
      });
    }, { once: true });
  }
})();
