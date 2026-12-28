// ELITE EDUCATION — vazifalar, testlar, bildirishnomalar, xabarlar, reyting
(function () {
  var E = window.ELITE;
  if (!E) return;
  var esc = E.escapeHtml;
  var icon = E.icon;
  var icons = E.icons;
  var toast = E.toast;
  var api = E.api;
  var root = document.getElementById('pageRoot');
  var page = root ? root.getAttribute('data-page') : '';
  var role = E.me ? E.me.role : (document.body.getAttribute('data-role') || '');
  var ALLOWED_EXT = ['pdf', 'png', 'jpg', 'jpeg', 'txt', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'zip'];

  function errText(err) { return err && err.message ? err.message : 'Xatolik yuz berdi.'; }
  var fmtTime = E.fmtTimestamp;
  var fmtChatTime = E.fmtTimestamp;
  function showError(box, msg) {
    if (!box) { toast(msg, true); return; }
    box.textContent = msg || '';
    box.style.display = msg ? 'block' : 'none';
  }
  function statusBadge(status) {
    var cls = {
      'Yangi': 'st-new',
      'Topshirilgan': 'st-submitted',
      'Tekshirilgan': 'st-reviewed',
      "Muddati o'tgan": 'st-overdue'
    }[status] || 'st-new';
    return '<span class="status-badge ' + cls + '">' + esc(status) + '</span>';
  }
  function badgeChip(b) {
    return '<span class="badge-chip" title="' + esc(b.note || '') + '">' + icon(b.icon || 'award') + ' ' + esc(b.name) + '</span>';
  }
  function fileLink(fileId, fileName) {
    if (!fileId) return '<span class="muted">-</span>';
    return '<a class="file-link" href="/api/files/' + Number(fileId) + '" target="_blank" rel="noopener">' + icon('paperclip') + ' ' + esc(fileName || 'Fayl') + '</a>';
  }
  function readFileBase64(input) {
    if (!input || !input.files || !input.files.length) return Promise.resolve(null);
    var f = input.files[0];
    var ext = (f.name.split('.').pop() || '').toLowerCase();
    if (ALLOWED_EXT.indexOf(ext) === -1) return Promise.reject(new Error('Fayl formati ruxsat etilmagan.'));
    if (f.size > 5 * 1024 * 1024) return Promise.reject(new Error('Fayl hajmi 5 MB dan oshmasligi kerak.'));
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve({ filename: f.name, data_base64: String(reader.result) }); };
      reader.onerror = function () { reject(new Error('Faylni o\'qib bo\'lmadi.')); };
      reader.readAsDataURL(f);
    });
  }
  function groupSelectHtml(groups, id, selected) {
    return '<select id="' + id + '">' + (groups || []).map(function (g) {
      return '<option value="' + g.id + '"' + (String(g.id) === String(selected || '') ? ' selected' : '') + '>' + esc(g.name) + '</option>';
    }).join('') + '</select>';
  }

  // ---------- Bildirishnoma qo'ng'iroqchasi (barcha sahifalarda) ----------
  async function refreshNotifications() {
    var bell = document.getElementById('notificationBtn');
    var menu = document.getElementById('notificationsMenu');
    if (!bell || !menu) return;
    try {
      var data = await api('/api/notifications');
      if (!data) return;
      var oldBadge = bell.querySelector('.notif-badge');
      if (oldBadge) oldBadge.remove();
      if (data.unread > 0) {
        var badge = document.createElement('span');
        badge.className = 'notif-badge';
        badge.textContent = data.unread > 99 ? '99+' : String(data.unread);
        bell.appendChild(badge);
      }
      var list = (data.notifications || []).slice(0, 20);
      var html = '<div class="notif-head"><h4>Bildirishnomalar' + (data.unread ? ' <span class="notif-count">(' + data.unread + ')</span>' : '') + '</h4>'
        + (data.unread ? '<button type="button" class="notif-readall" data-notif-action="read-all">Barchasini o\'qilgan</button>' : '') + '</div>';
      if (!list.length) html += '<p class="notif-empty">Hozircha yangi bildirishnoma yo\'q.</p>';
      else {
        html += '<div class="notif-list">' + list.map(function (n) {
          return '<div class="notif-item' + (n.is_read ? '' : ' unread') + '">'
            + '<div class="notif-item-top">' + esc(n.title) + (n.is_read ? '' : '<span class="notif-dot"></span>') + '</div>'
            + '<div class="notif-item-body">' + esc(n.body || '') + '</div>'
            + '<div class="notif-item-foot"><span>' + esc(fmtTime(n.created_at)) + '</span>'
            + (n.is_read ? '' : '<button type="button" data-notif-action="read" data-notif-id="' + n.id + '">O\'qilgan</button>') + '</div>'
            + '</div>';
        }).join('') + '</div>';
      }
      menu.innerHTML = html;
    } catch (e) { console.error(e); }
  }

  async function refreshMessageBadge() {
    if (role !== 'teacher' && role !== 'parent') return;
    try {
      var data = await api('/api/messages/unread');
      if (!data) return;
      document.querySelectorAll('.sidebar nav a').forEach(function (a) {
        if (!a.getAttribute('href') || a.getAttribute('href').indexOf('/messages') === -1) return;
        var old = a.querySelector('.menu-badge');
        if (old) old.remove();
        if (data.unread > 0) {
          var badge = document.createElement('span');
          badge.className = 'menu-badge';
          badge.textContent = data.unread > 99 ? '99+' : String(data.unread);
          a.appendChild(badge);
        }
      });
    } catch (e) {}
  }

  function initBellActions() {
    var menu = document.getElementById('notificationsMenu');
    if (!menu) return;
    menu.addEventListener('click', async function (e) {
      var btn = e.target.closest('button[data-notif-action]');
      if (!btn) return;
      e.stopPropagation();
      try {
        if (btn.getAttribute('data-notif-action') === 'read-all') await api('/api/notifications/read-all', { method: 'POST' });
        else await api('/api/notifications/' + btn.getAttribute('data-notif-id') + '/read', { method: 'POST' });
        await refreshNotifications();
      } catch (err) { toast(errText(err), true); }
    });
  }

  // ---------- Real-vaqt SSE ulanishi (avtomatik qayta ulanish bilan) ----------
  var sse = null;
  var sseConnected = false;
  var sseListeners = [];
  function onSseEvent(fn) { sseListeners.push(fn); }
  function dispatchSse(event, data) {
    sseListeners.forEach(function (fn) {
      try { fn(event, data); } catch (err) { console.error(err); }
    });
  }
  function connectSSE() {
    if (typeof EventSource === 'undefined' || !E.me) return;
    if (sse && sse.readyState !== EventSource.CLOSED) return;
    if (sse) { try { sse.close(); } catch (err) {} }
    sse = new EventSource('/api/events');
    sse.addEventListener('connected', function () {
      sseConnected = true;
      refreshNotifications();
      refreshMessageBadge();
      dispatchSse('connected', {});
    });
    sse.addEventListener('session-ended', function () {
      sseConnected = false;
      if (sse) { try { sse.close(); } catch (err) {} sse = null; }
      window.location.href = '/';
    });
    ['notification', 'notifications-updated', 'message', 'messages-read'].forEach(function (name) {
      sse.addEventListener(name, function (e) {
        var data = {};
        try { data = JSON.parse(e.data); } catch (err) {}
        if (name === 'notification' || name === 'notifications-updated') refreshNotifications();
        else refreshMessageBadge();
        dispatchSse(name, data);
      });
    });
    sse.onerror = function () {
      sseConnected = false;
      dispatchSse('disconnected', {});
      // Server "retry: 1000" yuboradi; EventSource o'zini qayta ulaydi.
      // Internet uzilib CLOSED holatiga tushsa, qo'lda 1 soniyada qayta ulaymiz.
      if (sse && sse.readyState === EventSource.CLOSED) {
        setTimeout(connectSSE, 1000);
      }
    };
  }
  window.addEventListener('online', function () {
    sseConnected = false;
    if (sse) { try { sse.close(); } catch (err) {} sse = null; }
    connectSSE();
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') {
      refreshNotifications();
      refreshMessageBadge();
      dispatchSse('visible', {});
      if (!sseConnected) connectSSE();
    }
  });

  window.addEventListener('elite:me', function () {
    role = E.me ? E.me.role : role;
    refreshNotifications();
    refreshMessageBadge();
    connectSSE();
  });

  // =========================================================
  // UYGA VAZIFALAR
  // =========================================================
  async function homeworkPage() {
    var [hwRes, groupsRes] = await Promise.all([api('/api/homework'), api('/api/groups')]);
    if (!hwRes) return;
    var homework = hwRes.homework || [];
    var groups = (groupsRes && groupsRes.groups) || [];

    function formHtml() {
      if (role !== 'teacher') return '';
      return '<section class="panel purple-edge"><h3>' + icon('plus-circle') + ' <span>Yangi uyga vazifa</span></h3>'
        + '<p class="panel-subtitle">Guruh, tavsif, topshirish muddati va ixtiyoriy fayl</p>'
        + '<form id="hwCreateForm" class="form-grid one-col">'
        + (groups.length ? '<div class="field"><label for="hwGroup">Guruh</label>' + groupSelectHtml(groups, 'hwGroup') + '</div>'
          : '<div class="error-message">Avval o\'z guruhingizni yarating.</div>')
        + '<div class="field"><label for="hwTitle">Vazifa nomi</label><input id="hwTitle" required maxlength="160" placeholder="Masalan: 1-bob mashqlari"></div>'
        + '<div class="field"><label for="hwDesc">Tavsif</label><textarea id="hwDesc" rows="3" placeholder="Topshiriq shar ti..."></textarea></div>'
        + '<div class="field"><label for="hwDue">Topshirish muddati</label><input id="hwDue" type="date" required value="' + E.today() + '"></div>'
        + '<div class="field"><label for="hwFile">Fayl (ixtiyoriy, ≤ 5 MB)</label><input id="hwFile" type="file"></div>'
        + '<p class="error-message" id="hwFormError" style="display:none"></p>'
        + '<button type="submit" class="add-student" id="hwCreateBtn">' + icon('send') + ' Vazifani e\'lon qilish</button>'
        + '</form></section>';
    }

    function draw() {
      var canCreate = role === 'teacher';
      root.innerHTML = '<div class="page-grid ' + (canCreate ? 'cols-2' : 'cols-1') + '">'
        + formHtml()
        + '<section class="panel"><h3>' + icon('clipboard-list') + ' <span>Vazifalar</span></h3>'
        + (homework.length ? '<div class="feat-list">' + homework.map(renderHomework).join('') + '</div>'
          : '<div class="empty-note">Hozircha vazifa yo\'q.</div>')
        + '</section></div>';
      icons();
    }

    function renderHomework(h) {
      var head = '<div class="feat-card-head"><div><strong>' + esc(h.title) + '</strong>'
        + '<div class="feat-meta">' + esc(h.group_name || '') + ' · ' + esc(h.teacher_name || '')
        + ' · Muddati: ' + esc(E.fmtDate(h.due_date)) + '</div></div>'
        + fileLink(h.file_id, h.file_name) + '</div>'
        + (h.description ? '<p class="feat-desc">' + esc(h.description) + '</p>' : '');
      if (role === 'teacher' || role === 'admin') {
        var subs = h.submissions || [];
        var rows = subs.length ? '<table class="feat-table"><thead><tr><th>O\'quvchi</th><th>Javob / Fayl</th><th>Topshirilgan</th><th>Baho va izoh</th><th>Amal</th></tr></thead><tbody>'
          + subs.map(function (s) {
            return '<tr><td><strong>' + esc(s.student_name) + '</strong><br><small>' + esc(s.student_code || '') + '</small></td>'
              + '<td>' + esc((s.answer_text || '').slice(0, 160) || '-') + (s.answer_text && s.answer_text.length > 160 ? '…' : '')
              + '<br>' + fileLink(s.file_id, s.file_name) + '</td>'
              + '<td>' + esc(fmtTime(s.submitted_at)) + '</td>'
              + '<td>' + (s.grade !== null && s.grade !== undefined ? '<strong>' + s.grade + ' ball</strong><br><small>' + esc(s.comment || '') + '</small>' : statusBadge('Topshirilgan')) + '</td>'
              + '<td>' + (role === 'teacher' ? '<button type="button" class="edit-btn" data-hw-review="' + s.id + '">' + icon('check-check') + ' Tekshirish</button>' : '-') + '</td></tr>';
          }).join('') + '</tbody></table>'
          : '<div class="empty-note">Topshiriqlar hali yo\'q.</div>';
        return '<div class="feat-card">' + head
          + '<div class="feat-stats"><span>' + statusBadge('Yangi') + ' ' + (h.stats ? h.stats.pending : 0) + '</span>'
          + '<span>' + statusBadge('Topshirilgan') + ' ' + (h.stats ? h.stats.submitted : 0) + '</span>'
          + '<span>' + statusBadge('Tekshirilgan') + ' ' + (h.stats ? h.stats.reviewed : 0) + '</span></div>'
          + rows + '</div>';
      }
      var items = h.items || [];
      return '<div class="feat-card">' + head
        + items.map(function (it) {
          var sub = it.submission;
          var out = '<div class="feat-subject-row"><div><strong>' + esc(it.student_name) + '</strong> ' + statusBadge(it.status) + '</div>';
          if (sub) {
            out += '<div class="feat-answer">' + (sub.answer_text ? '<p>' + esc(sub.answer_text) + '</p>' : '')
              + fileLink(sub.file_id, sub.file_name)
              + (sub.grade !== null && sub.grade !== undefined ? '<div class="feat-review-note"><strong>' + sub.grade + ' ball</strong> — ' + esc(sub.comment || 'Izoh yo\'q') + '</div>' : '')
              + '</div>';
          }
          if (role === 'student' && (!sub || sub.grade === null || sub.grade === undefined)) {
            out += '<form class="hw-submit-form" data-hw-id="' + h.id + '">'
              + '<textarea name="answer_text" rows="2" placeholder="Javobingizni yozing...">' + esc(sub ? sub.answer_text || '' : '') + '</textarea>'
              + '<input type="file" name="file">'
              + '<button type="submit" class="add-student">' + icon('send') + ' ' + (sub ? 'Qayta topshirish' : 'Topshirish') + '</button>'
              + '</form>';
          }
          return out + '</div>';
        }).join('') + '</div>';
    }

    draw();

    root.addEventListener('submit', async function (e) {
      if (e.target.id === 'hwCreateForm') {
        e.preventDefault();
        showError(document.getElementById('hwFormError'), '');
        var btn = document.getElementById('hwCreateBtn');
        btn.disabled = true;
        try {
          var dueDate = E.checkDate(document.getElementById('hwDue').value, 'Topshirish muddati', true);
          var file = await readFileBase64(document.getElementById('hwFile'));
          await api('/api/homework', {
            method: 'POST',
            body: {
              group_id: document.getElementById('hwGroup').value,
              title: document.getElementById('hwTitle').value.trim(),
              description: document.getElementById('hwDesc').value.trim(),
              due_date: dueDate,
              file: file,
            }
          });
          toast('Vazifa e\'lon qilindi');
          hwRes = await api('/api/homework');
          homework = hwRes.homework || [];
          await refreshNotifications();
          draw();
        } catch (err) { showError(document.getElementById('hwFormError'), errText(err)); }
        finally { btn.disabled = false; }
        return;
      }
      if (e.target.classList.contains('hw-submit-form')) {
        e.preventDefault();
        var form = e.target;
        var submitBtn = form.querySelector('button[type="submit"]');
        submitBtn.disabled = true;
        try {
          var att = await readFileBase64(form.querySelector('input[name="file"]'));
          await api('/api/homework/' + form.getAttribute('data-hw-id') + '/submit', {
            method: 'POST',
            body: { answer_text: form.querySelector('textarea[name="answer_text"]').value, file: att }
          });
          toast('Vazifa topshirildi');
          hwRes = await api('/api/homework');
          homework = hwRes.homework || [];
          await refreshNotifications();
          draw();
        } catch (err) { toast(errText(err), true); }
        finally { submitBtn.disabled = false; }
      }
    });

    root.addEventListener('click', async function (e) {
      var btn = e.target.closest('button[data-hw-review]');
      if (!btn) return;
      var subId = btn.getAttribute('data-hw-review');
      var card = btn.closest('.feat-card');
      var box = card.querySelector('.review-box');
      if (box) { box.remove(); return; }
      box = document.createElement('div');
      box.className = 'review-box';
      box.innerHTML = '<form class="review-form" data-sub-id="' + subId + '">'
        + '<label>Baho: <select name="grade">' + [5, 4, 3, 2, 1].map(function (g) { return '<option value="' + g + '">' + g + '</option>'; }).join('') + '</select></label>'
        + '<input name="comment" placeholder="Izoh (ixtiyoriy)" maxlength="1000">'
        + '<button type="submit" class="add-student">' + icon('check') + ' Saqlash</button>'
        + '</form>';
      card.appendChild(box);
      icons();
      box.querySelector('form').addEventListener('submit', async function (ev) {
        ev.preventDefault();
        var f = ev.target;
        try {
          await api('/api/homework/submissions/' + f.getAttribute('data-sub-id') + '/review', {
            method: 'POST',
            body: { grade: f.querySelector('[name="grade"]').value, comment: f.querySelector('[name="comment"]').value }
          });
          toast('Vazifa baholandi');
          hwRes = await api('/api/homework');
          homework = hwRes.homework || [];
          await refreshNotifications();
          draw();
        } catch (err) { toast(errText(err), true); }
      });
    });
  }

  // =========================================================
  // TEST VA IMTIHONLAR
  // =========================================================
  async function testsPage() {
    var [testsRes, groupsRes] = await Promise.all([api('/api/tests'), api('/api/groups')]);
    if (!testsRes) return;
    var tests = testsRes.tests || [];
    var groups = (groupsRes && groupsRes.groups) || [];
    var activeTest = null;
    var running = null;
    var timerId = null;
    var nextQuestionId = 1;

    function teacherForm() {
      if (role !== 'teacher') return '';
      var qHtml = questionBlock(0);
      return '<section class="panel purple-edge"><h3>' + icon('file-check-2') + ' <span>Yangi test yaratish</span></h3>'
        + '<p class="panel-subtitle">Savollar, variantlar, to\'g\'ri javob, vaqt va maksimal ball</p>'
        + '<form id="testCreateForm" class="form-grid one-col">'
        + '<div class="field"><label for="tGroup">Guruh</label>' + groupSelectHtml(groups, 'tGroup') + '</div>'
        + '<div class="field"><label for="tTitle">Test nomi</label><input id="tTitle" required maxlength="160"></div>'
        + '<div class="field"><label for="tDesc">Tavsif</label><textarea id="tDesc" rows="2"></textarea></div>'
        + '<div class="field-row"><div class="field"><label for="tTime">Vaqt chegarasi (daqiqa)</label><input id="tTime" type="number" min="1" max="180" value="15" required></div>'
        + '<div class="field"><label for="tMax">Maksimal ball (avtomatik)</label><input id="tMax" type="number" min="1" value="1" readonly required></div></div>'
        + '<div id="testQuestions">' + qHtml + '</div>'
        + '<button type="button" class="btn-secondary" id="addQuestionBtn">' + icon('plus') + ' Savol qo\'shish</button>'
        + '<p class="error-message" id="testFormError" style="display:none"></p>'
        + '<button type="submit" class="add-student">' + icon('save') + ' Testni saqlash</button>'
        + '</form></section>';
    }

    function questionBlock(idx) {
      return '<div class="question-builder" data-qidx="' + idx + '">'
        + '<strong>Savol ' + (idx + 1) + '</strong>'
        + '<input name="question" placeholder="Savol matni" required>'
        + '<div class="q-options">'
        + [0, 1, 2, 3].map(function (o) {
          return '<label class="q-opt"><input type="radio" name="correct_' + idx + '" value="' + o + '"' + (o === 0 ? ' checked' : '') + '>'
            + '<input name="option" placeholder="Variant ' + (o + 1) + '"' + (o < 2 ? ' required' : '') + '></label>';
        }).join('') + '</div>'
        + '<label>Ball: <input name="points" type="number" min="1" max="1000000" step="1" value="1" required style="width:80px"></label>'
        + '<button type="button" class="delete-btn remove-question">' + icon('trash-2') + '</button>'
        + '</div>';
    }

    function updateTestTotal() {
      var max = document.getElementById('tMax');
      if (!max) return;
      var total = Array.from(document.querySelectorAll('#testQuestions input[name=points]')).reduce(function(sum,field){ return sum + (Number(field.value) || 0); }, 0);
      max.value = total;
      document.querySelectorAll('#testQuestions .question-builder > strong').forEach(function(el,i){ el.textContent = 'Savol ' + (i+1); });
    }

    function draw() {
      var right = '';
      if (running) right = renderRunning();
      else if (activeTest) right = renderDetail();
      else if (role === 'student') right = '<section class="panel"><h3>' + icon('file-check-2') + ' <span>Testlar</span></h3>'
        + (tests.length ? '<div class="feat-list">' + tests.map(function (t) {
          return '<div class="feat-card"><div class="feat-card-head"><div><strong>' + esc(t.title) + '</strong>'
            + '<div class="feat-meta">' + esc(t.teacher_name || '') + ' · ' + esc(t.time_limit_min) + ' daqiqa · ' + esc(t.max_score) + ' ball</div></div>'
            + '<button type="button" class="add-student" data-test-start="' + t.id + '">' + icon('play') + ' Boshlash</button></div></div>';
        }).join('') + '</div>' : '<div class="empty-note">Sizga test hali berilmagan.</div>') + '</section>';
      else if (role === 'admin' || role === 'parent') right = renderResultsPanel();
      else right = '<section class="panel"><h3>' + icon('file-check-2') + ' <span>Testlarim</span></h3>'
        + (tests.length ? '<div class="feat-list">' + tests.map(function (t) {
          return '<div class="feat-card"><div class="feat-card-head"><div><strong>' + esc(t.title) + '</strong>'
            + '<div class="feat-meta">' + esc(t.group_name || '') + ' · ' + t.question_count + ' savol · ' + esc(t.max_score) + ' ball</div></div>'
            + '<button type="button" class="edit-btn" data-test-open="' + t.id + '">Ko\'rish</button></div></div>';
        }).join('') + '</div>' : '<div class="empty-note">Testlar hali yo\'q.</div>') + '</section>';

      root.innerHTML = '<div class="page-grid ' + (role === 'teacher' ? 'cols-2' : 'cols-1') + '">'
        + teacherForm() + right + '</div>';
      icons();
    }

    function renderResultsPanel() {
      return '<section class="panel"><h3>' + icon('bar-chart-3') + ' <span>' + (role === 'admin' ? 'Umumiy test natijalari' : 'Farzand test natijalari') + '</span></h3>'
        + '<div class="table-wrap"><table class="feat-table"><thead><tr><th>Test</th><th>O\'quvchi</th><th>Ball</th><th>Foiz</th><th>Holat</th><th>Vaqt</th></tr></thead><tbody>'
        + (resultsCache.length ? resultsCache.map(function (r) {
          var pct = r.max_score ? Math.round(r.score * 100 / r.max_score) : 0;
          return '<tr><td>' + esc(r.test_title) + '</td><td>' + esc(r.student_name || '') + '</td>'
            + '<td><strong>' + r.score + ' / ' + r.max_score + '</strong></td><td>' + pct + '%</td>'
            + '<td>' + (r.status === 'expired' ? statusBadge("Muddati o'tgan") : statusBadge('Tekshirilgan')) + '</td>'
            + '<td>' + esc(fmtTime(r.finished_at)) + '</td></tr>';
        }).join('') : '<tr><td colspan="6" class="no-results-row">Natijalar hali yo\'q</td></tr>') + '</tbody></table></div></section>';
    }
    var resultsCache = [];

    function renderDetail() {
      var t = activeTest;
      var html = '<section class="panel"><h3>' + icon('file-check-2') + ' <span>' + esc(t.title) + '</span></h3>'
        + '<div class="feat-meta">' + esc(t.group_name || '') + ' · ' + esc(t.time_limit_min) + ' daqiqa · Maksimal: ' + esc(t.max_score) + ' ball</div>';
      if (t.description) html += '<p class="feat-desc">' + esc(t.description) + '</p>';
      html += '<div class="feat-list">' + (t.questions || []).map(function (q, i) {
        return '<div class="feat-card"><strong>' + (i + 1) + '. ' + esc(q.question) + '</strong>'
          + '<ul class="q-review">' + (q.options || []).map(function (o, oi) {
            var cls = t.include_answers && oi === q.correct_index ? 'correct-option' : '';
            return '<li class="' + cls + '">' + esc(o) + (t.include_answers && oi === q.correct_index ? ' ✓' : '') + '</li>';
          }).join('') + '</ul>'
          + (t.include_answers ? '<small class="muted">' + q.points + ' ball · To\'g\'ri javob: ' + esc(q.options[q.correct_index]) + '</small>' : '')
          + '</div>';
      }).join('') + '</div>';
      if (t.attempt && t.attempt.status !== 'in_progress') {
        html += '<div class="test-result-box">' + icon('award') + ' Natija: <strong>' + t.attempt.score + ' / ' + t.attempt.max_score + '</strong> ball</div>';
      }
      if (t.attempts) {
        html += '<h4 class="feat-subtitle">Natijalar</h4><div class="table-wrap"><table class="feat-table"><thead><tr><th>O\'quvchi</th><th>Ball</th><th>Foiz</th><th>Holat</th></tr></thead><tbody>'
          + (t.attempts.length ? t.attempts.map(function (a) {
            var pct = a.max_score ? Math.round(a.score * 100 / a.max_score) : 0;
            return '<tr><td>' + esc(a.student_name) + '</td><td>' + a.score + ' / ' + a.max_score + '</td><td>' + pct + '%</td><td>' + esc(a.status) + '</td></tr>';
          }).join('') : '<tr><td colspan="4" class="no-results-row">Hali yakunlaganlar yo\'q</td></tr>') + '</tbody></table></div>';
      }
      return html + '<button type="button" class="btn-secondary" id="testBackBtn">Orqaga</button></section>';
    }

    function renderRunning() {
      var r = running;
      var html = '<section class="panel"><h3>' + icon('timer') + ' <span>' + esc(r.test.title) + '</span></h3>'
        + '<div class="test-timer" id="testTimer">Qolgan vaqt: --:--</div>'
        + '<form id="testRunForm"><div class="feat-list">' + r.questions.map(function (q, i) {
          return '<div class="feat-card"><strong>' + (i + 1) + '. ' + esc(q.question) + '</strong> <small class="muted">(' + q.points + ' ball)</small>'
            + '<div class="q-run-options">' + q.options.map(function (o, oi) {
              return '<label><input type="radio" name="q_' + q.id + '" value="' + oi + '"> ' + esc(o) + '</label>';
            }).join('') + '</div></div>';
        }).join('') + '</div><button type="submit" class="add-student">' + icon('check') + ' Testni yakunlash</button></form></section>';
      return html;
    }

    function startTimer() {
      if (timerId) clearInterval(timerId);
      var deadline = Date.now() + Math.max(0, Number(running.remaining_ms) || 0);
      function tick() {
        var left = Math.max(0, Math.floor((deadline - Date.now()) / 1000));
        var el = document.getElementById('testTimer');
        if (el) {
          el.textContent = 'Qolgan vaqt: ' + String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0');
          el.classList.toggle('timer-low', left <= 60);
        }
        if (left <= 0) {
          clearInterval(timerId);
          if (running) submitRunning();
        }
      }
      timerId = setInterval(tick, 1000);
      tick();
    }

    async function submitRunning() {
      if (!running) return;
      var form = document.getElementById('testRunForm');
      var answers = {};
      if (form) {
        form.querySelectorAll('input[type="radio"]:checked').forEach(function (r) {
          answers[r.name.replace('q_', '')] = Number(r.value);
        });
      }
      var attemptId = running.attempt.id;
      var testId = running.test.id;
      running = null;
      if (timerId) { clearInterval(timerId); timerId = null; }
      try {
        var res = await api('/api/tests/attempts/' + attemptId + '/submit', { method: 'POST', body: { answers: answers } });
        var detail = await api('/api/tests/' + testId);
        activeTest = detail.test;
        toast('Test baholandi: ' + res.score + ' / ' + res.max_score);
        await refreshNotifications();
        draw();
      } catch (err) { toast(errText(err), true); draw(); }
    }

    if (role === 'admin' || role === 'parent') {
      var res = await api('/api/tests/results');
      resultsCache = (res && res.results) || [];
    }
    draw();
    root.addEventListener('input', function(e) { if(e.target.matches('#testQuestions input[name=points]')) updateTestTotal(); });

    root.addEventListener('click', async function (e) {
      if (e.target.closest('#addQuestionBtn')) {
        var box = document.getElementById('testQuestions');
        var idx = nextQuestionId++;
        box.insertAdjacentHTML('beforeend', questionBlock(idx));
        updateTestTotal();
        icons();
        return;
      }
      var rem = e.target.closest('.remove-question');
      if (rem) {
        var all = document.querySelectorAll('#testQuestions .question-builder');
        if (all.length > 1) rem.closest('.question-builder').remove();
        updateTestTotal();
        return;
      }
      if (e.target.closest('#testBackBtn')) { activeTest = null; running = null; draw(); return; }
      var openBtn = e.target.closest('button[data-test-open]');
      if (openBtn) {
        try {
          var d = await api('/api/tests/' + openBtn.getAttribute('data-test-open'));
          activeTest = d.test;
          draw();
        } catch (err) { toast(errText(err), true); }
        return;
      }
      var startBtn = e.target.closest('button[data-test-start]');
      if (startBtn) {
        try {
          var s = await api('/api/tests/' + startBtn.getAttribute('data-test-start') + '/start', { method: 'POST' });
          running = { attempt: s.attempt, test: { id: startBtn.getAttribute('data-test-start'), title: activeTest ? '' : '', time_limit_min: 15 }, questions: s.questions, remaining_ms: s.remaining_ms };
          var found = tests.find(function (t) { return String(t.id) === String(startBtn.getAttribute('data-test-start')); });
          if (found) running.test = found;
          else {
            var det = await api('/api/tests/' + startBtn.getAttribute('data-test-start'));
            running.test = det.test;
          }
          draw();
          startTimer();
        } catch (err) { toast(errText(err), true); }
      }
    });

    root.addEventListener('submit', async function (e) {
      if (e.target.id === 'testRunForm') {
        e.preventDefault();
        await submitRunning();
        return;
      }
      if (e.target.id !== 'testCreateForm') return;
      e.preventDefault();
      var btn = document.getElementById('testCreateBtn') || e.target.querySelector('button[type="submit"]');
      btn.disabled = true;
      showError(document.getElementById('testFormError'), '');
      try {
        var questions = [];
        e.target.querySelectorAll('.question-builder').forEach(function (qb) {
          var raw = Array.from(qb.querySelectorAll('input[name="option"]')).map(function (i) { return i.value.trim(); });
          var corr = qb.querySelector('input[name^="correct_"]:checked');
          var chosen = corr ? Number(corr.value) : -1;
          if (chosen < 0 || !raw[chosen]) throw new Error("To'g'ri javob varianti bo'sh qolmasligi kerak.");
          var opts = raw.filter(Boolean);
          var correct = raw.slice(0,chosen).filter(Boolean).length;
          var points = Number(qb.querySelector('input[name="points"]').value);
          if(opts.length<2 || !Number.isSafeInteger(points) || points<1) throw new Error("Kamida ikkita variant va musbat butun ball kiriting.");
          questions.push({
            question: qb.querySelector('input[name="question"]').value.trim(),
            options: opts,
            correct_index: correct,
            points: points,
          });
        });
        await api('/api/tests', {
          method: 'POST',
          body: {
            group_id: document.getElementById('tGroup').value,
            title: document.getElementById('tTitle').value.trim(),
            description: document.getElementById('tDesc').value.trim(),
            time_limit_min: Number(document.getElementById('tTime').value),
            max_score: questions.reduce(function(sum,q){return sum+q.points;},0),
            questions: questions,
          }
        });
        toast('Test yaratildi');
        var tr = await api('/api/tests');
        tests = tr.tests || [];
        await refreshNotifications();
        draw();
      } catch (err) { showError(document.getElementById('testFormError'), errText(err)); }
      finally { btn.disabled = false; }
    });
  }

  // =========================================================
  // XABARLAR
  // =========================================================
  async function messagesPage() {
    if (role !== 'teacher' && role !== 'parent') {
      root.innerHTML = '<section class="panel"><h3>' + icon('message-square') + ' <span>Shaxsiy xabarlar</span></h3>'
        + '<p class="muted">Shaxsiy yozishmalar faqat o\'qituvchi va unga biriktirilgan o\'quvchining ota-onasi o\'rtasida olib boriladi.</p></section>';
      return;
    }
    // E.me /api/me orqali asinxron yuklanadi; chat ID lari ishlatilishidan oldin kutamiz
    if (!E.me && typeof E.loadMe === 'function') await E.loadMe();
    if (!E.me) return;
    var threadsRes = await api('/api/messages/threads');
    if (!threadsRes) return;
    // Server ro'yxatda faqat o'z tomoni ID sini qaytaradi (o'qituvchi -> parent_id,
    // ota-ona -> teacher_id). Har bir threadni ikkala ID bilan to'ldiramiz.
    function normId(v, fallback) {
      var n = Number(v);
      if (Number.isInteger(n) && n > 0) return n;
      var f = Number(fallback);
      return Number.isInteger(f) && f > 0 ? f : 0;
    }
    var myTeacherId = normId(threadsRes.my_teacher_id);
    var myParentId = normId(threadsRes.my_parent_id);
    function normThread(t) {
      t = t || {};
      return {
        teacher_id: normId(t.teacher_id, myTeacherId),
        parent_id: normId(t.parent_id, myParentId),
        teacher_user_id: t.teacher_user_id,
        parent_user_id: t.parent_user_id,
        other_name: t.other_name,
        last_body: t.last_body,
        last_at: t.last_at,
        unread: Number(t.unread || 0),
      };
    }
    function normThreads(list) { return (list || []).map(normThread); }
    function threadKey(t) {
      return normId(t && t.teacher_id, myTeacherId) + '-' + normId(t && t.parent_id, myParentId);
    }
    function activeFrom(t) {
      var n = normThread(t);
      return { teacher_id: n.teacher_id, parent_id: n.parent_id, other_name: n.other_name };
    }
    var threads = normThreads(threadsRes.threads);
    var stateKey = 'elite_chat_state_v1_' + E.me.id;
    var drafts = {};
    var savedActive = null;
    try {
      var saved = JSON.parse(sessionStorage.getItem(stateKey) || '{}');
      drafts = saved.drafts || {};
      savedActive = saved.active || null;
    } catch (err) {}
    var active = null;
    if (savedActive) {
      var savedKey = threadKey(savedActive);
      var restored = threads.find(function (t) { return threadKey(t) === savedKey; });
      if (restored) active = activeFrom(restored);
    }
    if (!active && threads.length) active = activeFrom(threads[0]);
    var messages = [];
    var justSent = false;
    var reloading = false;
    var sending = false;
    var threadLoadVersion = 0;

    function saveState() {
      try { sessionStorage.setItem(stateKey, JSON.stringify({ active: active, drafts: drafts })); } catch (err) {}
    }
    function captureDraft() {
      var input = document.getElementById('chatInput');
      if (input && active) drafts[threadKey(active)] = input.value;
    }
    function updateConnStatus() {
      var el = document.getElementById('chatConnStatus');
      if (el) el.textContent = sseConnected ? 'Jonli ulanish' : 'Qayta ulanmoqda...';
    }

    async function refreshThreads() {
      var t = await api('/api/messages/threads');
      if (t && t.threads) {
        if (normId(t.my_teacher_id)) myTeacherId = normId(t.my_teacher_id);
        if (normId(t.my_parent_id)) myParentId = normId(t.my_parent_id);
        threads = normThreads(t.threads);
      }
    }
    async function loadThread() {
      var version = ++threadLoadVersion;
      var selected = active ? threadKey(active) : '';
      var r = active ? await api('/api/messages/' + active.teacher_id + '/' + active.parent_id) : null;
      if (version !== threadLoadVersion || selected !== (active ? threadKey(active) : '')) return;
      messages = (r && r.messages) || [];
      await refreshThreads();
      refreshMessageBadge();
    }
    async function reloadActive() {
      if (reloading) return;
      reloading = true;
      try { await loadThread(); draw(); }
      catch (err) { updateConnStatus(); }
      finally { reloading = false; }
    }
    if (active) await loadThread();

    // Keep the chat shell, composer and scroll container mounted during live updates.
    var renderedThreadKey = null;
    var renderedThreads = null;
    var renderedHistory = null;
    root.innerHTML = '<div class="chat-layout">'
      + '<section class="panel chat-sidebar"><h3>' + icon('message-square') + ' <span>Chatlar</span></h3>'
      + '<div id="chatThreads"></div></section>'
      + '<section class="panel chat-main"></section></div>';
    icons();
    var chatLayout = root.querySelector('.chat-layout');
    var phoneThreadOpen = Boolean(active);
    function showPhoneThread(open) {
      phoneThreadOpen = Boolean(open);
      chatLayout.classList.toggle('chat-mobile-thread', phoneThreadOpen);
      if (phoneThreadOpen && window.matchMedia('(max-width: 1023px)').matches) {
        window.scrollTo(0, 0);
        var history = document.getElementById('chatHistory');
        if (history) history.scrollTop = history.scrollHeight;
      }
    }
    function syncChatViewport() {
      var viewport = window.visualViewport;
      chatLayout.closest('main').style.setProperty('--chat-viewport-height',
        (viewport ? viewport.height : window.innerHeight) + 'px');
    }
    window.addEventListener('resize', syncChatViewport);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', syncChatViewport);
    syncChatViewport();
    showPhoneThread(phoneThreadOpen);

    function draw() {
      var key = active ? threadKey(active) : '';
      var threadHtml = (threads.length ? threads.map(function (t) {
          var isActive = key === threadKey(t);
          return '<button type="button" class="chat-thread' + (isActive ? ' active' : '') + '" data-thread-teacher="' + t.teacher_id + '" data-thread-parent="' + t.parent_id + '" data-thread-name="' + esc(t.other_name) + '">'
            + '<span class="chat-thread-name">' + esc(t.other_name) + (Number(t.unread) ? '<span class="menu-badge">' + t.unread + '</span>' : '') + '</span>'
            + '<small>' + esc((t.last_body || 'Xabar yo\'q').slice(0, 60)) + '</small>'
            + '<small class="muted">' + esc(fmtChatTime(t.last_at)) + '</small></button>';
        }).join('') : '<div class="empty-note">Sizga biriktirilgan chat hali yo\'q.</div>');
      if (threadHtml !== renderedThreads) {
        document.getElementById('chatThreads').innerHTML = threadHtml;
        renderedThreads = threadHtml;
      }
      var switched = key !== renderedThreadKey;
      if (switched) {
        root.querySelector('.chat-main').innerHTML = active
          ? '<button type="button" class="chat-mobile-back" aria-label="Chatlar ro‘yxatiga qaytish">' + icon('arrow-left') + ' Chatlar</button><h3>' + icon('user-round') + ' <span id="chatOtherName">' + esc(active.other_name) + '</span>'
            + '<small class="muted" id="chatConnStatus"></small></h3>'
            + '<div class="chat-history" id="chatHistory"></div>'
            + '<form id="chatForm" class="chat-form"><input id="chatInput" maxlength="2000" placeholder="Xabar yozing..." required autocomplete="off">'
            + '<button type="submit" class="add-student">' + icon('send') + '</button></form>'
          : '<div class="empty-note">Chatingizni tanlang.</div>';
        renderedThreadKey = key;
        renderedHistory = null;
        var input = document.getElementById('chatInput');
        if (input) input.value = drafts[key] || '';
        icons();
      }
      var hist = document.getElementById('chatHistory');
      if (hist) {
        var nearBottom = hist.scrollHeight - hist.scrollTop - hist.clientHeight < 60;
        var prevScrollTop = hist.scrollTop;
        var historyHtml = (messages.length ? messages.map(function (m) {
            var mine = Number(m.sender_user_id) === Number(E.me.id);
            return '<div class="chat-bubble' + (mine ? ' mine' : '') + '">'
              + '<div>' + esc(m.body) + '</div><small>' + esc(fmtChatTime(m.created_at))
              + (mine ? (Number(m.is_read) ? ' · O\'qildi' : ' · Yuborildi') : '') + '</small></div>';
          }).join('') : '<div class="empty-note">Yozishmani boshlang.</div>');
        if (historyHtml !== renderedHistory) {
          hist.innerHTML = historyHtml;
          renderedHistory = historyHtml;
          hist.scrollTop = switched || justSent || nearBottom ? hist.scrollHeight : prevScrollTop;
        } else if (justSent || switched) {
          hist.scrollTop = hist.scrollHeight;
        }
        document.querySelector('#chatForm button[type="submit"]').disabled = sending;
        var name = document.getElementById('chatOtherName');
        if (name && name.textContent !== active.other_name) name.textContent = active.other_name;
      }
      justSent = false;
      updateConnStatus();
      saveState();
    }
    draw();

    // Real-vaqtda kelgan xabarni faqat normalizatsiya qilingan o'z chatlarimizga qo'shamiz
    function handleIncomingMessage(m, retried) {
      if (!m) return;
      var key = threadKey(m);
      if (key === '0-0') return;
      var t = threads.find(function (x) { return threadKey(x) === key; });
      if (!t) {
        if (!retried) refreshThreads().then(function () { handleIncomingMessage(m, true); });
        else refreshMessageBadge();
        return;
      }
      var isMine = Number(m.sender_user_id) === Number(E.me.id);
      var isActive = Boolean(active && threadKey(active) === key);
      t.last_body = m.body;
      t.last_at = m.created_at;
      if (!isMine && !isActive) t.unread = Number(t.unread || 0) + 1;
      if (isActive) {
        if (!messages.some(function (x) { return Number(x.id) === Number(m.id); })) messages.push(m);
        draw();
        if (!isMine) loadThread().then(function () { draw(); refreshMessageBadge(); });
      } else {
        draw();
      }
      refreshMessageBadge();
      refreshNotifications();
    }

    function applyReadIds(ids) {
      if (!ids || !ids.length) return;
      var changed = false;
      var list = ids.map(Number);
      messages.forEach(function (m) {
        if (list.indexOf(Number(m.id)) !== -1 && !Number(m.is_read)) { m.is_read = 1; changed = true; }
      });
      if (changed) draw();
    }

    onSseEvent(function (event, data) {
      if (event === 'message') { handleIncomingMessage(data); return; }
      if (event === 'messages-read') {
        if (data && data.read_ids && active
          && Number(data.teacher_id) === active.teacher_id && Number(data.parent_id) === active.parent_id) {
          applyReadIds(data.read_ids);
        }
        refreshThreads().then(draw);
        refreshMessageBadge();
      } else if (event === 'connected' || event === 'visible') {
        updateConnStatus();
        // Qayta ulanganda uzilish paytida yuborilgan xabarlarni ham serverdan qayta yuklaymiz
        reloadActive();
      } else if (event === 'disconnected') {
        updateConnStatus();
      }
    });
    connectSSE();
    updateConnStatus();

    root.addEventListener('input', function (e) {
      if (e.target && e.target.id === 'chatInput' && active) {
        drafts[threadKey(active)] = e.target.value;
        saveState();
      }
    });

    root.addEventListener('click', async function (e) {
      if (e.target.closest('.chat-mobile-back')) { showPhoneThread(false); return; }
      var btn = e.target.closest('button[data-thread-teacher]');
      if (!btn || sending) return;
      captureDraft();
      if (active && threadKey(active) === Number(btn.getAttribute('data-thread-teacher')) + '-' + Number(btn.getAttribute('data-thread-parent'))) {
        showPhoneThread(true); return;
      }
      active = {
        teacher_id: Number(btn.getAttribute('data-thread-teacher')),
        parent_id: Number(btn.getAttribute('data-thread-parent')),
        other_name: btn.getAttribute('data-thread-name'),
      };
      messages = [];
      showPhoneThread(true);
      draw();
      await loadThread();
      draw();
    });

    root.addEventListener('submit', async function (e) {
      if (e.target.id !== 'chatForm' || !active) return;
      e.preventDefault();
      var input = document.getElementById('chatInput');
      if (sending) return;
      var text = input.value.trim();
      if (!text) return;
      var key = (window.crypto && crypto.randomUUID)
        ? crypto.randomUUID()
        : ('m-' + Date.now() + '-' + Math.random().toString(36).slice(2));
      sending = true;
      var btn = e.target.querySelector('button[type="submit"]');
      if (btn) btn.disabled = true;
      try {
        var res = await api('/api/messages/' + active.teacher_id + '/' + active.parent_id, {
          method: 'POST',
          headers: { 'Idempotency-Key': key },
          body: { body: text, idempotency_key: key },
        });
        var liveInput = document.getElementById('chatInput');
        // Preserve a new draft typed while the request was pending.
        if (liveInput && liveInput.value.trim() === text) {
          liveInput.value = '';
          drafts[threadKey(active)] = '';
        }
        justSent = true;
        if (res && res.message && !res.message.duplicate) handleIncomingMessage(res.message);
        await loadThread();
        await refreshNotifications();
        draw();
      } catch (err) { toast(errText(err), true); }
      finally {
        sending = false;
        var liveBtn = document.querySelector('#chatForm button[type="submit"]');
        if (liveBtn) liveBtn.disabled = false;
      }
    });
  }

  // =========================================================
  // REYTING VA YUTUQLAR
  // =========================================================
  async function ratingPage() {
    var [rRes, gRes] = await Promise.all([api('/api/rating'), api('/api/groups')]);
    if (!rRes) return;
    var groups = (gRes && gRes.groups) || rRes.groups || [];
    var data = rRes;
    var selected = '';

    function draw() {
      var rules = data.rules || {};
      root.innerHTML = '<div class="page-grid cols-1">'
        + '<section class="panel purple-edge"><h3>' + icon('trophy') + ' <span>Reyting qoidalari va nishonlar</span></h3>'
        + '<p class="feat-desc">' + esc(rules.text || '') + '</p>'
        + '<div class="badge-legend">'
        +   '<span class="badge-chip">' + icon('award') + " A'lochi (o'rtacha ≥ 4.5)</span>"
        +   '<span class="badge-chip">' + icon('shield-check') + ' 100% davomat</span>'
        +   '<span class="badge-chip">' + icon('flame') + " Faol o'quvchi (2 vazifa + 1 test)</span>"
        +   '<span class="badge-chip">' + icon('trophy') + ' Top 3</span>'
        + '</div>'
        + (groups.length > 1 ? '<div class="field"><label for="ratingGroup">Guruhni tanlang</label><select id="ratingGroup"><option value="">Barcha guruhlar</option>'
            + groups.map(function (g) { return '<option value="' + g.id + '"' + (String(g.id) === String(selected) ? ' selected' : '') + '>' + esc(g.name) + '</option>'; }).join('')
            + '</select></div>' : '')
        + '</section>'
        + '<section class="panel"><h3>' + icon('bar-chart-3') + ' <span>' + (data.personal ? 'Mening natijam va yutuqlarim' : 'Guruh reytingi') + '</span></h3>'
        + (data.personal ? renderPersonal() : renderTable())
        + '</section></div>';
      icons();
      var sel = document.getElementById('ratingGroup');
      if (sel) sel.addEventListener('change', async function () {
        selected = sel.value;
        var res = await api('/api/rating' + (selected ? '?group_id=' + encodeURIComponent(selected) : ''));
        if (res) { data = res; draw(); }
      });
    }

    function renderPersonal() {
      var rows = data.rows || [];
      if (!rows.length) return '<div class="empty-note">Reyting ma\'lumoti hali yo\'q.</div>';
      return '<p class="muted">Boshqa o\'quvchilarning shaxsiy ma\'lumotlari oshkor qilinmaydi. Guruhda jami ' + esc(rows[0].group_size) + ' ta o\'quvchi bor.</p>'
        + rows.map(function (r) {
          return '<div class="rating-card">'
            + '<div class="rating-top"><div><strong>' + esc(r.group_name) + '</strong>'
            + '<div class="feat-meta">O\'rningiz: <span class="rating-rank">' + r.rank + ' / ' + r.group_size + '</span></div></div>'
            + '<div class="rating-score">' + r.total + ' <small>ball</small></div></div>'
            + '<div class="rating-metrics">'
            +   '<div><small>Baho balli</small><strong>' + r.grade_points + ' / 100</strong><small>O\'rtacha: ' + (r.avg_grade === null ? '-' : r.avg_grade) + '</small></div>'
            +   '<div><small>Test balli</small><strong>' + r.test_points + ' / 100</strong><small>Yakunlangan testlar foizi</small></div>'
            +   '<div><small>Davomat balli</small><strong>' + r.attendance_points + ' / 100</strong><small>' + (r.attendance_percent === null ? 'Yozuv yo\'q' : r.attendance_percent + '%') + '</small></div>'
            + '</div>'
            + '<div class="badge-list">' + (r.badges.length ? r.badges.map(badgeChip).join('') : '<span class="muted">Hali nishon yo\'q</span>') + '</div>'
            + '</div>';
        }).join('');
    }

    function renderTable() {
      var rows = data.rows || [];
      if (!rows.length) return '<div class="empty-note">Reyting ma\'lumoti hali yo\'q.</div>';
      return '<div class="table-wrap"><table class="feat-table"><thead><tr><th>O\'rin</th><th>O\'quvchi</th><th>Guruh</th><th>O\'rtacha baho</th><th>Baho balli</th><th>Test balli</th><th>Davomat</th><th>Umumiy</th><th>Nishonlar</th></tr></thead><tbody>'
        + rows.map(function (r) {
          return '<tr><td><strong>#' + r.rank + '</strong></td><td><strong>' + esc(r.student_name) + '</strong><br><small>' + esc(r.student_code || '') + '</small></td>'
            + '<td>' + esc(r.group_name) + '</td><td>' + (r.avg_grade === null ? '-' : r.avg_grade) + '</td>'
            + '<td>' + r.grade_points + '</td><td>' + r.test_points + '</td>'
            + '<td>' + (r.attendance_percent === null ? '-' : r.attendance_percent + '%') + '</td>'
            + '<td><strong>' + r.total + '</strong></td><td class="badge-list">' + r.badges.map(badgeChip).join(' ') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    draw();
  }

  // ---------- Init ----------
  window.ELITE_FEATURES = {
    'feat-homework': homeworkPage,
    'feat-tests': testsPage,
    'feat-messages': messagesPage,
    'feat-rating': ratingPage,
  };
  initBellActions();
  refreshNotifications();
  refreshMessageBadge();
})();
