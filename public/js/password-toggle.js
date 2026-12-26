(function () {
  var EYE = '<i data-lucide="eye"></i>';
  var EYE_OFF = '<i data-lucide="eye-off"></i>';

  function drawIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  function attach(input) {
    if (!input || input.dataset.passwordToggle === 'on') return;
    input.dataset.passwordToggle = 'on';

    var wrap = document.createElement('div');
    wrap.className = 'password-wrap';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);

    var toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'password-toggle';
    toggle.setAttribute('aria-label', "Parolni ko'rsatish");
    toggle.setAttribute('title', "Parolni ko'rsatish");
    toggle.setAttribute('aria-pressed', 'false');
    toggle.innerHTML = EYE;

    toggle.addEventListener('click', function () {
      var isPassword = input.type === 'password';
      input.type = isPassword ? 'text' : 'password';
      toggle.innerHTML = isPassword ? EYE_OFF : EYE;
      toggle.setAttribute('aria-label', isPassword ? 'Parolni yashirish' : "Parolni ko'rsatish");
      toggle.setAttribute('title', isPassword ? 'Parolni yashirish' : "Parolni ko'rsatish");
      toggle.setAttribute('aria-pressed', isPassword ? 'true' : 'false');
      drawIcons();
    });

    wrap.appendChild(toggle);
    drawIcons();
  }

  function init() {
    document.querySelectorAll('input[type="password"]').forEach(attach);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // Keyinroq dinamik qo'shilgan parol maydonlari uchun ham ishlaydi
  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(function (mutations) {
      mutations.forEach(function (mutation) {
        mutation.addedNodes.forEach(function (node) {
          if (!node || node.nodeType !== 1) return;
          if (node.matches && node.matches('input[type="password"]')) attach(node);
          if (node.querySelectorAll) {
            node.querySelectorAll('input[type="password"]').forEach(attach);
          }
        });
      });
    }).observe(document.documentElement, { childList: true, subtree: true });
  }
})();
