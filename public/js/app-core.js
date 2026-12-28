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

  // Excel/CSV formula injection protection: quote fields and force formula-like values to text.
  function csvCell(value) {
    var text = String(value == null ? '' : value);
    if (/^[\s\u200b\ufeff]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }

  function fmtMoney(value) {
    return Number(value || 0).toLocaleString('uz-UZ');
  }

  // Sana va oylar faqat matn sifatida tekshiriladi: Date.parse/UTC konvertatsiya qilinmaydi,
  // shuning uchun vaqt zonasi sabab bir kunga siljish yuz bermaydi.
  var DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  var TASHKENT_OFFSET_MS = 5 * 3600000;

  function isLeapYear(year) {
    return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  }
  function daysInMonth(year, month) {
    if (month === 2 && isLeapYear(year)) return 29;
    return DAYS_IN_MONTH[month - 1] || 0;
  }
  function isValidDate(value) {
    if (typeof value !== 'string' && typeof value !== 'number') return false;
    var s = String(value).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7)), d = Number(s.slice(8, 10));
    if (y < 1 || m < 1 || m > 12 || d < 1) return false;
    return d <= daysInMonth(y, m);
  }
  function isValidMonth(value) {
    if (typeof value !== 'string' && typeof value !== 'number') return false;
    var s = String(value).trim();
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) return false;
    return Number(s.slice(0, 4)) >= 1;
  }
  function dateError(value, label, required) {
    var shown = value === '' || value === undefined || value === null ? '(bo\'sh)' : String(value);
    var text = required
      ? label + ' kiritilishi shart va haqiqiy kalendar sanasi YYYY-MM-DD formatida bo\'lishi kerak (masalan, 2026-02-28).'
      : label + ' (' + shown + ') noto\'g\'ri: faqat haqiqiy kalendar sanasi YYYY-MM-DD formatida bo\'lishi kerak (masalan, 2026-02-28; 2026-02-31 va 2026-13-01 qabul qilinmaydi).';
    return new Error(text);
  }
  function monthError(value, label) {
    var shown = value === '' || value === undefined || value === null ? '(bo\'sh)' : String(value);
    return new Error(label + ' (' + shown + ') noto\'g\'ri: YYYY-MM formatida, 01–12 oralig\'ida bo\'lishi kerak (masalan, 2026-12).');
  }
  function today() {
    // O'zbekiston (UTC+5): UTC sanasidan foydalanilsa 00:00–05:00 orasida bir kunga orqaga siljiydi
    return new Date(Date.now() + TASHKENT_OFFSET_MS).toISOString().slice(0, 10);
  }
  function monthNow() { return today().slice(0, 7); }
  function checkDate(value, label, required, fallback) {
    if (value !== undefined && value !== null && typeof value !== 'string' && typeof value !== 'number') {
      throw dateError(value, label, false);
    }
    var s = value === undefined || value === null ? '' : String(value).trim();
    if (s === '') {
      if (required) throw dateError(value, label, true);
      return fallback === undefined ? '' : fallback;
    }
    if (!isValidDate(s)) throw dateError(s, label, false);
    return s;
  }

  // Server timestamps are stored in UTC. Convert only timestamps, not calendar dates.
  function fmtTimestamp(value) {
    if (value == null || value === '') return '-';
    var s = String(value).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return isValidDate(s) ? s : '-';
    var m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})?$/i.exec(s);
    if (!m || !isValidDate(m[1]) || Number(m[2]) > 23 || Number(m[3]) > 59 || Number(m[4] || 0) > 59) return '-';
    s = s.replace(' ', 'T').replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
    if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(s)) s += 'Z';
    var d = new Date(s);
    if (!Number.isFinite(d.getTime())) return '-';
    try {
      var p = {};
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).forEach(function (part) { p[part.type] = part.value; });
      return p.year + '-' + p.month + '-' + p.day + ' ' + (p.hour === '24' ? '00' : p.hour) + ':' + p.minute;
    } catch (_) {
      return new Date(d.getTime() + TASHKENT_OFFSET_MS).toISOString().slice(0, 16).replace('T', ' ');
    }
  }

  function fmtDate(value) {
    var s = String(value || '').slice(0, 10);
    if (!isValidDate(s)) return '-';
    var parts = s.split('-');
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

  function avatarUrl(version) {
    return typeof version === 'string' && /^[a-f0-9-]{36}$/.test(version)
      ? '/api/profile/avatar?v=' + encodeURIComponent(version) : '';
  }

  function setAvatar(el, name, version) {
    el.textContent = initials(name);
    const url = avatarUrl(version);
    if (!url) return;
    const img = document.createElement('img');
    img.alt = 'Profil rasmi';
    img.src = url;
    img.onerror = function () { if (img.parentNode === el) img.remove(); };
    el.appendChild(img);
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
      document.querySelectorAll('.profile-icon').forEach(function (el) {
        setAvatar(el, name, me.user.avatar_version);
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

  // Bir martalik parol oynasi: ko'rsatish (ko'z belgisi), nusxalash, yopilganda tozalash
  function showOneTimePassword(password, title, subtitle) {
    var value = String(password == null ? '' : password);
    var old = document.querySelector('.otp-backdrop');
    if (old) old.remove();

    var backdrop = document.createElement('div');
    backdrop.className = 'otp-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.innerHTML = ''
      + '<div class="otp-modal">'
      +   '<div class="otp-head"><i data-lucide="key-round"></i><h3>' + escapeHtml(title || 'Yangi parol') + '</h3></div>'
      +   '<p class="otp-note">' + escapeHtml(subtitle || "Bu parol faqat bir marta ko'rsatiladi. Oynani yopgach, uni qayta ko'rib bo'lmaydi.") + '</p>'
      +   '<label class="otp-label" for="otpValue">Parol</label>'
      +   '<input id="otpValue" type="password" readonly autocomplete="off" spellcheck="false">'
      +   '<div class="otp-actions">'
      +     '<button type="button" class="add-student" id="otpCopyBtn"><i data-lucide="copy"></i> Nusxalash</button>'
      +     '<button type="button" class="add-student btn-secondary" id="otpCloseBtn"><i data-lucide="check"></i> Tushunarli</button>'
      +   '</div>'
      + '</div>';
    document.body.appendChild(backdrop);
    var input = document.getElementById('otpValue');
    input.value = value;

    function close() {
      input.value = '';
      input.setAttribute('type', 'password');
      document.removeEventListener('keydown', onKey);
      backdrop.remove();
      icons();
    }
    function onKey(e) {
      if (e.key === 'Escape') close();
    }

    document.getElementById('otpCloseBtn').addEventListener('click', close);
    backdrop.addEventListener('click', function (e) { if (e.target === backdrop) close(); });
    document.addEventListener('keydown', onKey);

    document.getElementById('otpCopyBtn').addEventListener('click', async function () {
      var ok = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(value);
          ok = true;
        }
      } catch (e) {}
      if (!ok) {
        input.setAttribute('type', 'text');
        input.select();
        try { ok = document.execCommand('copy'); } catch (e) {}
        input.setAttribute('type', 'password');
      }
      toast(ok ? 'Parol nusxalandi.' : 'Nusxalash imkoni bo\'lmadi, parolni qo\'lda yozib oling.', !ok);
    });

    icons();
    return close;
  }

  // Yangi parol kiritish oynasi (ko'z belgisi bilan); yopilganda maydon tozalanadi
  function askNewPassword(subject, onSubmit) {
    var old = document.querySelector('.otp-backdrop');
    if (old) old.remove();

    var backdrop = document.createElement('div');
    backdrop.className = 'otp-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.innerHTML = ''
      + '<div class="otp-modal">'
      +   '<div class="otp-head"><i data-lucide="key-round"></i><h3>Parolni yangilash</h3></div>'
      +   '<p class="otp-note">' + escapeHtml(subject ? subject + ' uchun yangi parol kiriting.' : 'Yangi parol kiriting.') + ' Eski parol va eski sessiyalar bekor qilinadi.</p>'
      +   '<label class="otp-label" for="otpNewPass">Yangi parol</label>'
      +   '<input id="otpNewPass" type="password" autocomplete="new-password" placeholder="Kamida 4 belgi">'
      +   '<p class="otp-error" id="otpError" aria-live="polite"></p>'
      +   '<div class="otp-actions">'
      +     '<button type="button" class="add-student btn-secondary" id="otpGenBtn"><i data-lucide="refresh-cw"></i> Tasodifiy</button>'
      +     '<button type="button" class="add-student btn-secondary" id="otpCancelBtn"><i data-lucide="x"></i> Bekor qilish</button>'
      +     '<button type="button" class="add-student" id="otpSaveBtn"><i data-lucide="check"></i> Saqlash</button>'
      +   '</div>'
      + '</div>';
    document.body.appendChild(backdrop);
    var input = document.getElementById('otpNewPass');
    var errorEl = document.getElementById('otpError');

    function close() {
      input.value = '';
      input.setAttribute('type', 'password');
      document.removeEventListener('keydown', onKey);
      backdrop.remove();
      icons();
    }
    function onKey(e) {
      if (e.key === 'Escape') close();
      if (e.key === 'Enter') submit();
    }
    function submit() {
      var value = input.value;
      if (value.length < 8 || value.length > 128) {
        errorEl.textContent = "Parol kamida 8 belgidan iborat bo'lsin.";
        return;
      }
      errorEl.textContent = '';
      var btn = document.getElementById('otpSaveBtn');
      btn.disabled = true;
      Promise.resolve(onSubmit(value)).then(function () {
        close();
      }).catch(function (err) {
        errorEl.textContent = err && err.message ? err.message : 'Parolni yangilashda xatolik.';
      }).finally(function () {
        btn.disabled = false;
      });
    }

    document.getElementById('otpSaveBtn').addEventListener('click', submit);
    document.getElementById('otpCancelBtn').addEventListener('click', close);
    document.getElementById('otpGenBtn').addEventListener('click', function () {
      var alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      var arr = new Uint32Array(8);
      if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(arr);
      else for (var j = 0; j < arr.length; j++) arr[j] = Math.floor(Math.random() * alphabet.length);
      var generated = '';
      for (var i = 0; i < arr.length; i++) generated += alphabet[arr[i] % alphabet.length];
      input.value = generated;
      errorEl.textContent = '';
      icons();
    });
    backdrop.addEventListener('click', function (e) { if (e.target === backdrop) close(); });
    document.addEventListener('keydown', onKey);
    icons();
    input.focus();
    return close;
  }

  // Print a separate copy. Chromium's print dialog can return before the
  // preview is rendered, so never restore the masked preview in a finally block.
  var activeCredentialPrint = null;
  function clearCredentialPrint() {
    if (activeCredentialPrint) activeCredentialPrint();
  }
  async function printCredentialCards(source, passwords, bulk, button) {
    clearCredentialPrint();
    var sheet = document.createElement('div');
    sheet.className = 'credential-print-sheet';
    sheet.setAttribute('aria-hidden', 'true');
    var copy = source.cloneNode(true);
    sheet.appendChild(copy);
    var secrets = Array.from(sheet.querySelectorAll('.credential-secret'));
    if (secrets.length !== passwords.length || passwords.some(function(p){return !p;})) {
      toast("Kartochka paroli olinmadi.",true);return;
    }
    secrets.forEach(function(el,i){el.textContent=passwords[i];});
    sheet.querySelectorAll('.credential-eye').forEach(function(el){el.remove();});
    // Do not reveal credentials in the normal page. This copy is displayed in print media only.
    document.body.appendChild(sheet);
    document.body.classList.add('printing-credential');
    if(bulk)document.body.classList.add('printing-bulk-credentials');
    button.disabled=true;
    function cleanup(){
      window.removeEventListener('afterprint',cleanup);
      secrets.forEach(function(el){el.textContent='';});
      sheet.remove();
      document.body.classList.remove('printing-credential','printing-bulk-credentials');
      if(button.isConnected)button.disabled=false;
      if(activeCredentialPrint===cleanup)activeCredentialPrint=null;
    }
    activeCredentialPrint=cleanup;
    window.addEventListener('afterprint',cleanup,{once:true});
    try {
      await Promise.all(Array.from(sheet.querySelectorAll('img')).map(function(img){return img.decode();}));
      if(activeCredentialPrint!==cleanup)return;
      // Print preview consumes the copy after print() returns on some browsers.
      window.print();
    } catch(e) {
      cleanup();
      toast("Chop etishda xatolik. Qayta urinib ko'ring.",true);
    }
  }

  // Admin-only card loaded on demand, never included in list or CSV.
  async function openAccessCard(role, id, reveal) {
    try {
      var card = await api('/api/admin/access-card/' + encodeURIComponent(role) + '/' + encodeURIComponent(id));
      if(!card) return;
      document.querySelector('.credential-backdrop .credential-close')?.click();
      var overlay=document.createElement('div'); overlay.className='otp-backdrop credential-backdrop'; overlay.setAttribute('role','dialog'); overlay.setAttribute('aria-modal','true');
      overlay.innerHTML='<div class="otp-modal credential-modal"><div class="otp-head"><i data-lucide="id-card"></i><h3>Kirish kartochkasi</h3></div>'+
        '<div class="credential-card"><div class="credential-logo">ELITE <span>EDUCATION</span></div><div class="credential-role"></div><h3 class="credential-name"></h3><img class="credential-qr" alt="Saytga kirish QR-kodi"><div class="credential-site"></div><div class="credential-line"><strong>ID:</strong> <span class="credential-login"></span></div><div class="credential-line"><strong>Parol:</strong> <span class="credential-secret">••••••••••••</span> <button type="button" class="credential-eye" title="Parolni ko‘rsatish/yashirish" aria-label="Parolni ko‘rsatish/yashirish"><i data-lucide="eye"></i></button></div></div>'+
        '<p class="otp-note credential-notice"></p><div class="otp-actions"><button type="button" class="add-student credential-print"><i data-lucide="printer"></i> Chop etish</button><button type="button" class="add-student btn-secondary credential-close">Yopish</button></div></div>';
      document.body.appendChild(overlay);
      var $=function(sel){return overlay.querySelector(sel)};
      $('.credential-role').textContent=ROLE_LABELS[role]||role;
      $('.credential-name').textContent=card.full_name;
      $('.credential-login').textContent=card.username;
      $('.credential-site').textContent=card.website;
      $('.credential-qr').src=card.qr;
      var shown=false,secret=card.password||'';
      function setShown(v){shown=v;$('.credential-secret').textContent=v?secret:'••••••••••••';$('.credential-eye').innerHTML='<i data-lucide="'+(v?'eye-off':'eye')+'"></i>';icons();}
      function close(){clearCredentialPrint();secret='';card.password='';$('.credential-secret').textContent='';document.removeEventListener('keydown',onKey);overlay.remove();}
      function onKey(e){if(e.key==='Escape')close();}
      $('.credential-close').addEventListener('click',close);
      overlay.addEventListener('click',function(e){if(e.target===overlay)close();});
      document.addEventListener('keydown',onKey);
      if(!card.available){
        $('.credential-secret').textContent='Eski parol himoyalangan';
        $('.credential-eye').disabled=true;$('.credential-print').disabled=true;
        $('.credential-notice').textContent='Eski parolni ochib bo‘lmaydi. Admin “Parolni yangilash” orqali yangi parol yaratishi mumkin. Eski parol o‘zgarmaguncha ishlayveradi.';
      }else{
        $('.credential-notice').textContent='Kartochkani faqat hisob egasiga bering. QR-kod faqat sayt manzilini ochadi.';
        $('.credential-eye').addEventListener('click',function(){setShown(!shown);});
        $('.credential-print').addEventListener('click',function(){
          printCredentialCards($('.credential-card'),[secret],false,$('.credential-print'));
        });
        setShown(!!reveal);
      }
      icons(); $('.credential-close').focus();
    }catch(e){toast(e.message||'Kartochkani olishda xatolik.',true);}
  }
  // Admin bulk selection; fetch passwords only for explicitly selected rows.
  function mountBulkCards(tbody, role) {
    if (!tbody) return;
    var table=tbody.closest('table'), wrap=table.closest('.table-wrap')||table;
    var old=wrap.previousElementSibling;
    if(old&&old.classList.contains('bulk-card-toolbar')) old.remove();
    var head=table.querySelector('thead tr');
    head.querySelector('.bulk-select-cell')?.remove();
    var th=document.createElement('th');th.className='bulk-select-cell';
    th.innerHTML='<input type="checkbox" class="bulk-select-all" aria-label="Barchasini belgilash" title="Barchasini belgilash">';
    head.prepend(th);
    var boxes=[];
    tbody.querySelectorAll('tr').forEach(function(row){
      row.querySelector('.bulk-select-cell')?.remove();
      var action=row.querySelector('button[data-action="print-card"]');
      if(!action){var empty=row.querySelector('td[colspan]');if(empty)empty.colSpan=head.cells.length;return;}
      var cell=document.createElement('td');cell.className='bulk-select-cell';
      var box=document.createElement('input');box.type='checkbox';box.className='bulk-card-check';box.value=action.dataset.id;
      box.setAttribute('aria-label','Kartochkani belgilash: '+(row.innerText||'').trim().slice(0,100));
      cell.appendChild(box);row.prepend(cell);boxes.push(box);
    });
    var bar=document.createElement('div');bar.className='bulk-card-toolbar';
    bar.innerHTML='<span class="bulk-card-count" aria-live="polite">0 ta tanlandi</span><button type="button" class="excel-btn bulk-card-print" disabled><i data-lucide="printer"></i> Tanlanganlarni chop etish</button>';
    wrap.before(bar);
    var all=th.firstChild, button=bar.querySelector('button'), count=bar.querySelector('span'), busy=false;
    function update(){
      var selected=boxes.filter(function(b){return b.checked;}).length;
      all.checked=boxes.length>0&&selected===boxes.length;all.indeterminate=selected>0&&selected<boxes.length;
      all.disabled=!boxes.length||busy;button.disabled=!selected||busy;
      count.textContent=busy?'Kartochkalar yuklanmoqda...':selected+' ta tanlandi';
    }
    all.addEventListener('change',function(){boxes.forEach(function(b){b.checked=all.checked;});update();});
    boxes.forEach(function(b){b.addEventListener('change',update);});
    button.addEventListener('click',async function(){
      var ids=boxes.filter(function(b){return b.checked;}).map(function(b){return b.value;});
      if(!ids.length||busy)return;
      busy=true;boxes.forEach(function(b){b.disabled=true;});update();
      try{await openBulkAccessCards(role,ids);}finally{busy=false;boxes.forEach(function(b){b.disabled=false;});update();}
    });
    update();icons();
  }

  async function openBulkAccessCards(role,ids) {
    var cards=[], unavailable=0;
    try {
      for(var id of ids){
        var card;
        try{card=await api('/api/admin/access-card/'+encodeURIComponent(role)+'/'+encodeURIComponent(id));}
        catch(e){unavailable++;continue;}
        if(!card)return;
        if(!card.available||!card.password){unavailable++;continue;}
        cards.push(card);
      }
      if(!cards.length){toast("Chop etish uchun ochiq kartochka topilmadi. Eski parollar o'zgartirilmadi.",true);return;}
      document.querySelector('.credential-backdrop .credential-close')?.click();
      var overlay=document.createElement('div');overlay.className='otp-backdrop credential-backdrop';
      overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label','Tanlangan kartochkalar');
      overlay.innerHTML='<div class="otp-modal credential-modal credential-bulk-modal"><div class="otp-head"><i data-lucide="id-card"></i><h3>Tanlangan kirish kartochkalari</h3></div><p class="otp-note credential-bulk-note"></p><div class="credential-bulk-pages"></div><div class="otp-actions"><button type="button" class="add-student credential-bulk-print" disabled><i data-lucide="printer"></i> Barchasini chop etish</button><button type="button" class="add-student btn-secondary credential-close">Yopish</button></div></div>';
      document.body.appendChild(overlay);
      var pages=overlay.querySelector('.credential-bulk-pages'), button=overlay.querySelector('.credential-bulk-print'), note=overlay.querySelector('.credential-bulk-note'), nodes=[];
      note.textContent=cards.length+' ta kartochka. '+(unavailable?unavailable+" ta kartochka olinmadi (eski yoki mavjud bo'lmagan parol). Parollar o'zgartirilmadi. ":'')+"A4 varaqda 6 tagacha. Har bir kartochkani faqat hisob egasiga bering.";
      cards.forEach(function(c,index){
        if(index%6===0){var page=document.createElement('div');page.className='credential-bulk-page';pages.appendChild(page);}
        var el=document.createElement('div');el.className='credential-card';
        el.innerHTML='<div class="credential-logo">ELITE <span>EDUCATION</span></div><div class="credential-role"></div><h3 class="credential-name"></h3><img class="credential-qr" alt="Sayt QR-kodi"><div class="credential-site"></div><div class="credential-line"><strong>ID:</strong> <span class="credential-login"></span></div><div class="credential-line"><strong>Parol:</strong> <span class="credential-secret"></span></div>';
        el.querySelector('.credential-role').textContent=ROLE_LABELS[role]||role;
        el.querySelector('.credential-name').textContent=c.full_name;
        el.querySelector('.credential-login').textContent=c.username;
        el.querySelector('.credential-site').textContent=c.website;
        el.querySelector('.credential-qr').src=c.qr;
        el.querySelector('.credential-secret').textContent='•'.repeat(c.password.length);
        pages.lastElementChild.appendChild(el);nodes.push(el);
      });
      function close(){clearCredentialPrint();document.removeEventListener('keydown',onKey);cards.forEach(function(c){c.password='';});cards.length=0;nodes.length=0;overlay.remove();}
      function onKey(e){if(e.key==='Escape')close();}
      overlay.querySelector('.credential-close').addEventListener('click',close);
      overlay.addEventListener('click',function(e){if(e.target===overlay)close();});
      document.addEventListener('keydown',onKey);
      button.addEventListener('click',function(){
        printCredentialCards(pages,cards.map(function(c){return c.password;}),true,button);
      });
      icons();overlay.querySelector('.credential-close').focus();
      try{await Promise.all(nodes.map(function(el){return el.querySelector('img').decode();}));if(overlay.isConnected)button.disabled=false;}
      catch(e){if(overlay.isConnected)note.textContent+=" QR-kod yuklanmadi. Yopib, qayta urinib ko'ring.";}
    }catch(e){cards.forEach(function(c){c.password='';});toast(e.message||'Kartochkalarni olishda xatolik.',true);}
  }

  async function resetAccessCard(role,id,name) {
    if(!confirm(name+" uchun yangi avtomatik parol yaratilsinmi? Eski parol va sessiyalar bekor bo‘ladi."))return;
    try{
      await api('/api/admin/'+({student:'students',teacher:'teachers',parent:'parents'}[role])+'/'+id+'/password',{method:'POST',body:{}});
      toast('Yangi parol yaratildi.');await openAccessCard(role,id,true);
    }catch(e){toast(e.message||'Parolni yangilashda xatolik.',true);}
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
    csvCell: csvCell,
    fmtDate: fmtDate,
    fmtTimestamp: fmtTimestamp,
    today: today,
    monthNow: monthNow,
    avatarUrl: avatarUrl,
    setAvatar: setAvatar,
    isValidDate: isValidDate,
    isValidMonth: isValidMonth,
    dateError: dateError,
    monthError: monthError,
    checkDate: checkDate,
    initials: initials,
    icons: icons,
    icon: icon,
    toast: toast,
    applyTheme: applyTheme,
    loadSettings: loadSettings,
    loadMe: loadMe,
    showOneTimePassword: showOneTimePassword,
    askNewPassword: askNewPassword,
    openAccessCard: openAccessCard,
    resetAccessCard: resetAccessCard,
    mountBulkCards: mountBulkCards,
    me: null,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
