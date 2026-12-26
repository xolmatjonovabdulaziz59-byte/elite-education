// ELITE EDUCATION — umumiy interfeys yadrosi (barcha rollar uchun)
(function () {
  var ROLE_LABELS = { admin: 'Admin', teacher: "O'qituvchi", student: "O'quvchi", parent: 'Ota-ona' };

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmtMoney(value) {
    return Number(value || 0).toLocaleString('uz-UZ');
  }

  function fmtDate(value) {
    var parts = String(value || '').slice(0, 10).split('-');
    if (parts.length !== 3) return '-';
    return parts[2] + '.' + parts[1] + '.' + parts[0];
  }

  function icons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  function icon(name) { return '<i data-lucide="' + name + '"></i>'; }

  function toast(message, isError) {
    var box = document.querySelector('.toast-container');
    if (!box) {
      box = document.createElement('div');
      box.className = 'toast-container';
      document.body.appendChild(box);
    }
    var el = document.createElement('div');
    el.className = 'toast' + (isError ? ' error' : '');
    el.textContent = message;
    box.appendChild(el);
    setTimeout(function () { el.remove(); }, 3600);
  }

  async function api(url, options) {
    var opts = Object.assign({ headers: { Accept: 'application/json' } }, options || {});
    if (opts.body && typeof opts.body !== 'string') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }
    var res = await fetch(url, opts);
    if (res.status === 401) {
      window.location.href = '/';
      return null;
    }
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) {
      var err = new Error(data.error || 'Xatolik yuz berdi.');
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function initials(name) {
    var parts = String(name || 'E').trim().split(/\s+/);
    return (parts[0] ? parts[0][0] : 'E').toUpperCase() + (parts[1] ? parts[1][0] : '').toUpperCase();
  }

  function applyTheme(theme) {
    var value = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', value);
    try { localStorage.setItem('elite_theme', value); } catch (e) {}
  }

  async function loadSettings() {
    try {
      var s = await api('/api/settings');
      if (s) applyTheme(s.theme);
    } catch (e) {
      try { applyTheme(localStorage.getItem('elite_theme') || 'dark'); } catch (err) { applyTheme('dark'); }
    }
  }

  async function loadMe() {
    try {
      var me = await api('/api/me');
      if (!me) return null;
      window.ELITE.me = me.user;
      var name = me.user.full_name || ROLE_LABELS[me.user.role] || 'Foydalanuvchi';
      ['sidebarName', 'currentUserLabel'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.textContent = name;
      });
      document.querySelectorAll('.admin-profile p').forEach(function (el) {
        el.textContent = ROLE_LABELS[me.user.role] || 'Panel';
      });
      document.querySelectorAll('.topbar-profile small').forEach(function (el) {
        el.textContent = ROLE_LABELS[me.user.role] || '';
      });
      var avatar = null;
      try { avatar = localStorage.getItem('elite_avatar_' + me.user.id); } catch (e) {}
      document.querySelectorAll('.profile-icon').forEach(function (el) {
        if (avatar) el.innerHTML = '<img src="' + avatar + '" alt="Profil rasmi">';
        else if (!el.querySelector('img')) el.textContent = initials(name);
      });
      window.dispatchEvent(new CustomEvent('elite:me', { detail: me.user }));
      return me.user;
    } catch (e) {
      console.error(e);
      return null;
    }
  }

  function initLogout() {
    var btn = document.getElementById('logoutBtn');
    if (!btn) return;
    btn.addEventListener('click', async function (e) {
      e.preventDefault();
      try { await fetch('/api/logout', { method: 'POST' }); } finally { window.location.href = '/'; }
    });
  }

  function init() {
    try { applyTheme(localStorage.getItem('elite_theme') || 'dark'); } catch (e) { applyTheme('dark'); }
    initLogout();
    loadSettings();
    loadMe();
  }

  window.ELITE = {
    ROLE_LABELS: ROLE_LABELS,
    api: api,
    escapeHtml: escapeHtml,
    fmtMoney: fmtMoney,
    fmtDate: fmtDate,
    initials: initials,
    icons: icons,
    icon: icon,
    toast: toast,
    applyTheme: applyTheme,
    loadSettings: loadSettings,
    loadMe: loadMe,
    me: null,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
