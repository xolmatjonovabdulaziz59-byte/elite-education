// ELITE EDUCATION — barcha yangi bo'limlar (rol bo'yicha)
(function () {
  var E = window.ELITE;
  var esc = E.escapeHtml;
  var money = E.fmtMoney;
  var fdate = E.fmtDate;
  var root = document.getElementById('pageRoot');
  var main = document.querySelector('.main-content');
  if (!root || !main) return;

  var page = main.getAttribute('data-page');
  var DAYS = ["Yakshanba", "Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba"];
  var STATUS_LABELS = { keldi: 'Keldi', kelmadi: 'Kelmadi', kechikdi: 'Kechikdi' };
  var STATUS_BADGES = { keldi: 'badge-success', kelmadi: 'badge-danger', kechikdi: 'badge-purple' };

  function icon(name) { return '<i data-lucide="' + name + '"></i>'; }
  function refresh() { E.icons(); }
  var today = E.today;
  var monthNow = E.monthNow;
  // Xato matni textContent / toast orqali chiqariladi: HTML kodlash xabar buzmasligi uchun
  function errText(err) { return err && err.message ? String(err.message) : 'Xatolik yuz berdi.'; }

  function statsCard(iconName, title, value, subtitle, color) {
    return '<div class="stat-card card-' + (color || 'purple') + '">'
      + '<div class="stat-icon">' + icon(iconName) + '</div>'
      + '<p>' + esc(title) + '</p>'
      + '<h2>' + esc(value) + '</h2>'
      + '<span>' + esc(subtitle) + '</span>'
      + '</div>';
  }

  function tableHtml(headers, rows, emptyText) {
    var html = '<div class="table-wrap"><table><thead><tr>'
      + headers.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('')
      + '</tr></thead><tbody>';
    if (!rows.length) {
      html += '<tr class="no-results-row"><td colspan="' + headers.length + '">' + esc(emptyText || "Ma'lumot topilmadi") + '</td></tr>';
    } else {
      html += rows.join('');
    }
    return html + '</tbody></table></div>';
  }

  function checkList(name, items, selectedIds) {
    var set = (selectedIds || []).map(Number);
    if (!items.length) return '<div class="muted">Ro\'yxat bo\'sh</div>';
    return '<div class="check-list">' + items.map(function (item) {
      return '<label class="check-item"><input type="checkbox" name="' + name + '" value="' + item.id + '"'
        + (set.indexOf(Number(item.id)) !== -1 ? ' checked' : '') + '>'
        + '<span>' + esc(item.label) + '</span></label>';
    }).join('') + '</div>';
  }

  function checkedValues(form, name) {
    return Array.prototype.slice.call(form.querySelectorAll('input[name="' + name + '"]:checked'))
      .map(function (el) { return Number(el.value); });
  }

  function gradePill(value) {
    var n = Number(value);
    return '<span class="grade-pill' + (n <= 2 ? ' low' : '') + '">' + esc(n || '-') + '</span>';
  }

  function statusBadge(status) {
    return '<span class="badge ' + (STATUS_BADGES[status] || 'badge-cyan') + '">' + esc(STATUS_LABELS[status] || status || '-') + '</span>';
  }

  function bindTopbarFilter() {
    var input = document.getElementById('topbarSearch');
    if (!input) return;
    input.addEventListener('input', function () {
      var q = input.value.trim().toLowerCase();
      root.querySelectorAll('tbody tr').forEach(function (tr) {
        if (tr.classList.contains('no-results-row')) return;
        tr.style.display = !q || tr.textContent.toLowerCase().indexOf(q) !== -1 ? '' : 'none';
      });
    });
  }

  function hideError(box) { if (box) { box.style.display = 'none'; box.textContent = ''; } }
  function showError(box, msg) { if (box) { box.style.display = 'block'; box.textContent = msg; } }
  function errorBox(id) { return '<p id="' + (id || 'pageError') + '" class="error-message" aria-live="polite"></p>'; }
  function val(id) { var el = root.querySelector('#' + id); return el ? el.value : ''; }
  function setVal(id, value) { var el = root.querySelector('#' + id); if (el) el.value = value; }

  // To'lov summalarini frontend ham qat'iy tekshiradi (server ham xuddi shunday tekshiradi)
  function paymentMoney(raw, label, positiveOnly) {
    var text = String(raw == null ? '' : raw).trim();
    if (!/^\d+$/.test(text) || !Number.isSafeInteger(Number(text))) {
      throw new Error(label + " butun musbat son (so'm) bo'lishi kerak; manfiy, kasr, NaN yoki Infinity kiritib bo'lmaydi.");
    }
    var n = Number(text);
    if (positiveOnly && n === 0) throw new Error(label + " 0 dan katta bo'lishi kerak.");
    return n;
  }
  function requestKey() {
    try { if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID(); } catch (e) {}
    return 'pay-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  }

  // =========================================================
  // ADMIN: GURUHLAR
  // =========================================================
  async function adminGroups() {
    var [studentsRes, teachersRes, groupsRes] = await Promise.all([
      E.api('/api/admin/students'),
      E.api('/api/admin/teachers'),
      E.api('/api/admin/groups'),
    ]);
    if (!studentsRes) return;
    var students = studentsRes.students || [];
    var teachers = ((teachersRes && teachersRes.teachers) || []).map(function (t) {
      return { id: t.id, name: ((t.first_name || '') + ' ' + (t.last_name || '')).trim() };
    });
    var groups = (groupsRes && groupsRes.groups) || [];
    var editingId = null;
    var studentItems = students.map(function (s) {
      return { id: s.id, label: (s.first_name + ' ' + s.last_name).trim() + ' (' + s.student_code + ')' };
    });

    function draw() {
      root.innerHTML = '<div class="page-grid cols-2">'
        + '<section class="panel purple-edge"><h3>' + icon('users-round') + ' <span id="groupFormTitle">' + (editingId ? 'Guruhni tahrirlash' : 'Yangi guruh') + '</span></h3>'
        + '<p class="panel-subtitle">Guruh nomi, o\'qituvchisi va o\'quvchilarini belgilang</p>'
        + '<form id="groupForm"><div class="form-grid one-col">'
        + '<div class="field"><label for="gName">Guruh nomi</label><input id="gName" required placeholder="Masalan: Elite One"></div>'
        + '<div class="field"><label for="gTeacher">O\'qituvchi</label><select id="gTeacher"><option value="">Tanlanmagan</option>'
        + teachers.map(function (t) { return '<option value="' + t.id + '">' + esc(t.name) + '</option>'; }).join('')
        + '</select></div>'
        + '<div class="field"><label>O\'quvchilar</label>' + checkList('gStudents', studentItems) + '</div>'
        + '</div>' + errorBox('groupError')
        + '<div class="form-actions"><button type="submit" class="btn" id="groupSubmitBtn">' + icon(editingId ? 'save' : 'plus') + ' ' + (editingId ? 'O\'zgarishlarni saqlash' : 'Guruhni saqlash') + '</button>'
        + '<button type="button" class="btn btn-ghost" id="groupCancelBtn"' + (editingId ? '' : ' style="display:none"') + '>Bekor qilish</button></div>'
        + '</form></section>'
        + '<section class="panel cyan-edge"><h3>' + icon('list') + ' Guruhlar ro\'yxati</h3>'
        + '<p class="panel-subtitle">' + groups.length + ' ta guruh bazada</p>'
        + tableHtml(['Guruh', 'O\'qituvchi', 'O\'quvchilar', 'Tarkib', 'Amallar'],
          groups.map(function (g) {
            return '<tr><td><strong>' + esc(g.name) + '</strong></td>'
              + '<td>' + esc(g.teacher_name || '-') + '</td>'
              + '<td><span class="badge badge-cyan">' + g.student_count + '</span></td>'
              + '<td class="muted">' + esc((g.students || []).map(function (s) { return s.full_name; }).join(', ') || '-') + '</td>'
              + '<td><div class="actions">'
              + '<button type="button" class="edit-btn" data-action="edit" data-id="' + g.id + '" title="Tahrirlash">' + icon('pencil') + '</button>'
              + '<button type="button" class="delete-btn" data-action="delete" data-id="' + g.id + '" title="O\'chirish">' + icon('trash-2') + '</button>'
              + '</div></td></tr>';
          }), 'Guruhlar hali yo\'q')
        + '</section></div>';
      refresh();
    }

    async function reload() {
      var res = await E.api('/api/admin/groups');
      groups = (res && res.groups) || [];
      draw();
    }

    root.addEventListener('submit', async function (e) {
      if (e.target.id !== 'groupForm') return;
      e.preventDefault();
      var box = root.querySelector('#groupError');
      hideError(box);
      var payload = {
        name: val('gName').trim(),
        teacher_id: val('gTeacher') || null,
        student_ids: checkedValues(e.target, 'gStudents'),
      };
      if (!payload.name) return showError(box, 'Guruh nomini kiriting.');
      try {
        if (editingId) await E.api('/api/admin/groups/' + editingId, { method: 'PUT', body: payload });
        else await E.api('/api/admin/groups', { method: 'POST', body: payload });
        E.toast(editingId ? 'Guruh yangilandi' : 'Guruh yaratildi');
        editingId = null;
        await reload();
      } catch (err) { showError(box, err && err.message ? err.message : errText(err)); }
    });

    root.addEventListener('click', async function (e) {
      if (e.target.closest('#groupCancelBtn')) {
        editingId = null;
        draw();
        return;
      }
      var btn = e.target.closest('button[data-action]');
      if (!btn) return;
      var id = Number(btn.getAttribute('data-id'));
      var group = groups.find(function (g) { return Number(g.id) === id; });
      if (!group) return;
      if (btn.getAttribute('data-action') === 'edit') {
        editingId = id;
        draw();
        setVal('gName', group.name);
        setVal('gTeacher', group.teacher_id || '');
        var ids = (group.students || []).map(function (s) { return Number(s.id); });
        root.querySelectorAll('input[name="gStudents"]').forEach(function (cb) {
          cb.checked = ids.indexOf(Number(cb.value)) !== -1;
        });
        root.querySelector('#gName').focus();
      } else if (btn.getAttribute('data-action') === 'delete') {
        if (!confirm('"' + group.name + '" guruhini o\'chirishni tasdiqlaysizmi?')) return;
        try {
          await E.api('/api/admin/groups/' + id, { method: 'DELETE' });
          E.toast('Guruh o\'chirildi');
          await reload();
        } catch (err) { E.toast(errText(err), true); }
      }
    });

    draw();
  }

  // =========================================================
  // ADMIN: DARS JADVALI
  // =========================================================
  async function adminSchedule() {
    var [groupsRes, schedRes] = await Promise.all([E.api('/api/groups'), E.api('/api/schedule')]);
    if (!groupsRes || !schedRes) return;
    var groups = groupsRes.groups || [];
    var lessons = schedRes.schedule || [];
    var days = schedRes.days || DAYS;
    var editingId = null;

    function dayOptions(selected) {
      return days.map(function (d, i) {
        return '<option value="' + (i + 1) + '"' + (Number(selected) === i + 1 ? ' selected' : '') + '>' + esc(d) + '</option>';
      }).join('');
    }
    function groupOptions(selected) {
      return groups.map(function (g) {
        return '<option value="' + g.id + '"' + (Number(selected) === Number(g.id) ? ' selected' : '') + '>' + esc(g.name) + '</option>';
      }).join('');
    }

    function draw() {
      root.innerHTML = '<div class="page-grid cols-2">'
        + '<section class="panel purple-edge"><h3>' + icon('calendar-days') + ' <span id="lessonFormTitle">' + (editingId ? 'Darsni tahrirlash' : 'Dars qo\'shish') + '</span></h3>'
        + '<p class="panel-subtitle">Dars kuni, vaqti, fani va xonasini belgilang</p>'
        + '<form id="lessonForm"><div class="form-grid">'
        + '<div class="field full"><label for="lGroup">Guruh</label><select id="lGroup">' + (groupOptions(editingLesson && editingLesson.group_id) || '<option value="">Guruh yo\'q</option>') + '</select></div>'
        + '<div class="field"><label for="lDay">Dars kuni</label><select id="lDay">' + dayOptions(editingLesson ? editingLesson.day_of_week : 1) + '</select></div>'
        + '<div class="field"><label for="lSubject">Fan</label><input id="lSubject" required placeholder="Masalan: Matematika" value="' + esc(editingLesson ? editingLesson.subject : '') + '"></div>'
        + '<div class="field"><label for="lStart">Boshlanish</label><input id="lStart" type="time" value="' + esc(editingLesson ? editingLesson.start_time : '10:00') + '" required></div>'
        + '<div class="field"><label for="lEnd">Tugash</label><input id="lEnd" type="time" value="' + esc(editingLesson ? editingLesson.end_time : '11:30') + '" required></div>'
        + '<div class="field full"><label for="lRoom">Xona</label><input id="lRoom" placeholder="Masalan: 201" value="' + esc(editingLesson ? editingLesson.room || '' : '') + '"></div>'
        + '</div>' + errorBox('lessonError')
        + '<div class="form-actions"><button type="submit" class="btn">' + icon(editingId ? 'save' : 'plus') + ' ' + (editingId ? 'Saqlash' : 'Darsni qo\'shish') + '</button>'
        + '<button type="button" class="btn btn-ghost" id="lessonCancelBtn"' + (editingId ? '' : ' style="display:none"') + '>Bekor qilish</button></div>'
        + '</form></section>'
        + '<section class="panel cyan-edge"><h3>' + icon('list') + ' Darslar jadvali</h3>'
        + '<p class="panel-subtitle">' + lessons.length + ' ta dars</p>'
        + tableHtml(['Kun', 'Vaqt', 'Guruh', 'Fan', 'Xona', 'Amallar'],
          lessons.map(function (l) {
            return '<tr><td>' + esc(days[Number(l.day_of_week) - 1] || l.day_of_week) + '</td>'
              + '<td>' + esc(l.start_time) + ' – ' + esc(l.end_time) + '</td>'
              + '<td>' + esc(l.group_name) + '</td>'
              + '<td><strong>' + esc(l.subject) + '</strong></td>'
              + '<td>' + esc(l.room || '-') + '</td>'
              + '<td><div class="actions">'
              + '<button type="button" class="edit-btn" data-action="edit" data-id="' + l.id + '" title="Tahrirlash">' + icon('pencil') + '</button>'
              + '<button type="button" class="delete-btn" data-action="delete" data-id="' + l.id + '" title="O\'chirish">' + icon('trash-2') + '</button>'
              + '</div></td></tr>';
          }), 'Darslar qo\'shilmagan')
        + '</section></div>';
      refresh();
    }

    var editingLesson = null;
    async function reload() {
      var res = await E.api('/api/schedule');
      lessons = (res && res.schedule) || [];
      draw();
    }

    function toMinutes(value) {
      var m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || '').trim());
      return m ? Number(m[1]) * 60 + Number(m[2]) : null;
    }

    // Serverdagi tekshiruv bilan bir xil qoidalar: vaqt tartibi va 3 turdagi to'qnashuv
    function scheduleError(payload) {
      var start = toMinutes(payload.start_time);
      var end = toMinutes(payload.end_time);
      if (start === null || end === null) return "Boshlanish va tugash vaqtini HH:MM formatida kiriting.";
      if (end <= start) return "Dars tugash vaqti boshlanish vaqtidan keyin bo'lishi shart.";
      var group = groups.find(function (g) { return Number(g.id) === Number(payload.group_id); });
      if (!group) return 'Guruh topilmadi.';
      var roomKey = payload.room.toLowerCase();
      var reasons = [];
      function addReason(text) { if (reasons.indexOf(text) === -1) reasons.push(text); }
      lessons.forEach(function (other) {
        if (editingId && Number(other.id) === editingId) return;
        if (Number(other.day_of_week) !== Number(payload.day_of_week)) return;
        var oStart = toMinutes(other.start_time);
        var oEnd = toMinutes(other.end_time);
        if (oStart === null || oEnd === null || !(start < oEnd && oStart < end)) return;
        var otherGroup = groups.find(function (g) { return Number(g.id) === Number(other.group_id); });
        var sameGroup = Number(other.group_id) === Number(payload.group_id);
        var sameTeacher = !sameGroup && group.teacher_id != null && otherGroup &&
          Number(otherGroup.teacher_id) === Number(group.teacher_id);
        var sameRoom = !sameGroup && Boolean(roomKey) &&
          String(other.room || '').trim().toLowerCase() === roomKey;
        if (sameGroup) {
          addReason(`Bu guruhda shu kuni ${other.start_time}–${other.end_time} oralig'ida "${other.subject}" darsi bor.`);
        } else if (sameTeacher) {
          addReason(`${group.teacher_name || other.teacher_name || "O'qituvchi"} o'qituvchisi shu kuni ${other.start_time}–${other.end_time} oralig'ida ${other.group_name} guruhida dars beradi.`);
        }
        if (sameRoom) {
          addReason(`${payload.room} xonasi shu kuni ${other.start_time}–${other.end_time} oralig'ida band (${other.group_name}).`);
        }
      });
      if (reasons.length) return reasons.join(' ') + " Boshqa vaqt, guruh yoki xonani tanlang.";
      return null;
    }

    root.addEventListener('submit', async function (e) {
      if (e.target.id !== 'lessonForm') return;
      e.preventDefault();
      var box = root.querySelector('#lessonError');
      hideError(box);
      var payload = {
        group_id: val('lGroup'),
        day_of_week: Number(val('lDay')),
        subject: val('lSubject').trim(),
        start_time: val('lStart'),
        end_time: val('lEnd'),
        room: val('lRoom').trim(),
      };
      if (!payload.group_id) return showError(box, 'Avval guruh yarating.');
      var localError = scheduleError(payload);
      if (localError) return showError(box, localError);
      try {
        if (editingId) await E.api('/api/admin/schedule/' + editingId, { method: 'PUT', body: payload });
        else await E.api('/api/admin/schedule', { method: 'POST', body: payload });
        E.toast(editingId ? 'Dars yangilandi' : 'Dars qo\'shildi');
        editingId = null;
        editingLesson = null;
        await reload();
      } catch (err) { showError(box, err && err.message ? err.message : errText(err)); }
    });

    root.addEventListener('click', async function (e) {
      if (e.target.closest('#lessonCancelBtn')) {
        editingId = null;
        editingLesson = null;
        draw();
        return;
      }
      var btn = e.target.closest('button[data-action]');
      if (!btn) return;
      var id = Number(btn.getAttribute('data-id'));
      var lesson = lessons.find(function (l) { return Number(l.id) === id; });
      if (!lesson) return;
      if (btn.getAttribute('data-action') === 'edit') {
        editingId = id;
        editingLesson = lesson;
        draw();
      } else if (btn.getAttribute('data-action') === 'delete') {
        if (!confirm('Bu darsni o\'chirishni tasdiqlaysizmi?')) return;
        try {
          await E.api('/api/admin/schedule/' + id, { method: 'DELETE' });
          E.toast('Dars o\'chirildi');
          await reload();
        } catch (err) { E.toast(errText(err), true); }
      }
    });

    draw();
  }

  // =========================================================
  // ADMIN: NATIJALAR
  // =========================================================
  async function adminResults() {
    var [resRes, gradeRes, attRes] = await Promise.all([
      E.api('/api/results'),
      E.api('/api/grades'),
      E.api('/api/attendance'),
    ]);
    if (!resRes) return;
    var results = resRes.results || [];
    var grades = (gradeRes && gradeRes.grades) || [];
    var attendance = (attRes && attRes.attendance) || [];
    var groupNames = Array.from(new Set(results.map(function (r) { return r.group_name; }).filter(Boolean)));
    var filterGroup = '';

    function visible(list) {
      return filterGroup ? list.filter(function (x) { return x.group_name === filterGroup; }) : list;
    }

    function draw() {
      var rows = visible(results);
      var withGrades = rows.filter(function (r) { return r.average_grade !== null; });
      var avgOverall = withGrades.length
        ? (withGrades.reduce(function (s, r) { return s + Number(r.average_grade); }, 0) / withGrades.length).toFixed(2)
        : '-';
      var withAtt = rows.filter(function (r) { return r.attendance_percent !== null; });
      var attOverall = withAtt.length
        ? Math.round(withAtt.reduce(function (s, r) { return s + Number(r.attendance_percent); }, 0) / withAtt.length) + '%'
        : '-';

      root.innerHTML = '<section class="statistics">'
        + statsCard('graduation-cap', "O'quvchilar", rows.length, 'Tanlangan guruhlar', 'purple')
        + statsCard('star', "O'rtacha baho", avgOverall, 'Haqiqiy baholar bo\'yicha', 'cyan')
        + statsCard('clipboard-check', 'Davomat', attOverall, "Kelgan + kechikkanlar", 'purple')
        + statsCard('users-round', 'Guruhlar', groupNames.length, 'Bazadagi guruhlar', 'cyan')
        + '</section>'
        + '<section class="panel" style="margin-top:18px"><h3>' + icon('bar-chart-3') + ' Guruhlar kesimida natijalar</h3>'
        + '<p class="panel-subtitle">Har bir o\'quvchining o\'rtacha bahosi va davomat foizi</p>'
        + '<div class="form-actions" style="margin-top:0;margin-bottom:16px">'
        + '<select id="resultGroupFilter" style="max-width:260px"><option value="">Barcha guruhlar</option>'
        + groupNames.map(function (g) {
          return '<option value="' + esc(g) + '"' + (filterGroup === g ? ' selected' : '') + '>' + esc(g) + '</option>';
        }).join('') + '</select></div>'
        + tableHtml(['O\'quvchi', 'ID', 'Guruh', "O'qituvchi", 'Baholar soni', 'O\'rtacha baho', 'Davomat', 'Tafsilot'],
          rows.map(function (r) {
            return '<tr><td><strong>' + esc(r.full_name) + '</strong></td>'
              + '<td>' + esc(r.student_code) + '</td>'
              + '<td>' + esc(r.group_name || '-') + '</td>'
              + '<td>' + esc(r.teacher_name || '-') + '</td>'
              + '<td>' + r.grade_count + '</td>'
              + '<td>' + (r.average_grade !== null ? gradePill(r.average_grade) : '<span class="muted">-</span>') + '</td>'
              + '<td>' + (r.attendance_percent !== null ? '<span class="badge badge-cyan">' + r.attendance_percent + '%</span>' : '<span class="muted">-</span>') + '</td>'
              + '<td><button type="button" class="btn btn-ghost btn-small" data-student-id="' + r.id + '">Ko\'rish</button></td></tr>';
          }), 'O\'quvchilar yo\'q')
        + '</section>'
        + '<div id="resultDetail"></div>'
        + '<div class="page-grid cols-2" style="margin-top:18px">'
        + '<section class="panel purple-edge"><h3>' + icon('star') + ' So\'nggi baholar</h3>'
        + tableHtml(['O\'quvchi', 'Fan', 'Baho', 'Izoh', 'Sana'], visible(grades).slice(0, 12).map(function (g) {
          return '<tr><td>' + esc(g.student_name) + '</td><td>' + esc(g.subject) + '</td>'
            + '<td>' + gradePill(g.grade) + '</td><td class="muted">' + esc(g.comment || '-') + '</td>'
            + '<td class="muted">' + esc(fdate(g.date)) + '</td></tr>';
        }), 'Baholar qo\'yilmagan')
        + '</section>'
        + '<section class="panel cyan-edge"><h3>' + icon('clipboard-check') + ' So\'nggi davomat</h3>'
        + tableHtml(['O\'quvchi', 'Sana', 'Holat', 'Izoh'], visible(attendance).slice(0, 12).map(function (a) {
          return '<tr><td>' + esc(a.student_name) + '</td><td class="muted">' + esc(fdate(a.date)) + '</td>'
            + '<td>' + statusBadge(a.status) + '</td><td class="muted">' + esc(a.note || '-') + '</td></tr>';
        }), 'Davomat yozilmagan')
        + '</section></div>';
      refresh();
    }

    root.addEventListener('change', function (e) {
      if (e.target.id === 'resultGroupFilter') {
        filterGroup = e.target.value;
        draw();
      }
    });

    root.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-student-id]');
      if (!btn) return;
      var id = Number(btn.getAttribute('data-student-id'));
      var student = results.find(function (r) { return Number(r.id) === id; });
      var sGrades = grades.filter(function (g) { return Number(g.student_id) === id; });
      var sAtt = attendance.filter(function (a) { return Number(a.student_id) === id; });
      document.getElementById('resultDetail').innerHTML = '<section class="panel" style="margin-top:18px">'
        + '<h3>' + icon('user-round') + ' ' + esc(student.full_name) + ' — batafsil natijalar</h3>'
        + '<p class="panel-subtitle">' + esc(student.group_name || 'Guruhsiz') + ' · O\'rtacha baho: '
        + esc(student.average_grade !== null ? student.average_grade : '-') + ' · Davomat: '
        + esc(student.attendance_percent !== null ? student.attendance_percent + '%' : '-') + '</p>'
        + '<div class="page-grid cols-2">'
        + '<div>' + tableHtml(['Sana', 'Fan', 'Baho', 'Izoh'], sGrades.map(function (g) {
          return '<tr><td class="muted">' + esc(fdate(g.date)) + '</td><td>' + esc(g.subject) + '</td>'
            + '<td>' + gradePill(g.grade) + '</td><td class="muted">' + esc(g.comment || '-') + '</td></tr>';
        }), 'Baholar yo\'q') + '</div>'
        + '<div>' + tableHtml(['Sana', 'Holat', 'Izoh', "O'qituvchi"], sAtt.map(function (a) {
          return '<tr><td class="muted">' + esc(fdate(a.date)) + '</td><td>' + statusBadge(a.status) + '</td>'
            + '<td class="muted">' + esc(a.note || '-') + '</td><td class="muted">' + esc(a.teacher_name || '-') + '</td></tr>';
        }), 'Davomat yozuvlari yo\'q') + '</div></div></section>';
      refresh();
      document.getElementById('resultDetail').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });

    draw();
  }

  // =========================================================
  // ADMIN: OTA-ONALAR
  // =========================================================
  async function adminParents() {
    var [parentsRes, studentsRes] = await Promise.all([
      E.api('/api/admin/parents'),
      E.api('/api/admin/students'),
    ]);
    if (!parentsRes) return;
    var parents = parentsRes.parents || [];
    var students = studentsRes.students || [];
    var editingId = null;
    var studentItems = students.map(function (s) {
      return { id: s.id, label: (s.first_name + ' ' + s.last_name).trim() + ' (' + s.student_code + ')' };
    });

    function draw() {
      var editing = parents.find(function (p) { return Number(p.id) === editingId; });
      root.innerHTML = '<div class="page-grid cols-2">'
        + '<section class="panel purple-edge"><h3>' + icon('user-plus') + ' <span id="parentFormTitle">' + (editingId ? 'Ota-onani tahrirlash' : 'Ota-ona hisobi') + '</span></h3>'
        + '<p class="panel-subtitle">Alohida ID va parol yaratib, farzandlarini biriktiring</p>'
        + '<form id="parentForm"><div class="form-grid">'
        + '<div class="field"><label for="pFirst">Ism</label><input id="pFirst" required value="' + esc(editing ? editing.first_name : '') + '"></div>'
        + '<div class="field"><label for="pLast">Familiya</label><input id="pLast" required value="' + esc(editing ? editing.last_name : '') + '"></div>'
        + '<div class="field"><label for="pPhone">Telefon</label><input id="pPhone" placeholder="+998..." value="' + esc(editing ? editing.phone || '' : '') + '"></div>'
        + '<div class="field"><label>Login ID</label><input id="pUsername" disabled placeholder="Avtomatik yaratiladi" value="' + esc(editing ? editing.username || '' : '') + '"></div>'
        + '<div class="field full"><label>Parol</label><input disabled placeholder="Avtomatik yaratiladi"></div>'
        + '<div class="field full"><label>Farzandlar</label>' + checkList('pChildren', studentItems) + '</div>'
        + '</div>' + errorBox('parentError')
        + '<div class="form-actions"><button type="submit" class="btn">' + icon(editingId ? 'save' : 'plus') + ' ' + (editingId ? 'Saqlash' : 'Hisob yaratish') + '</button>'
        + '<button type="button" class="btn btn-ghost" id="parentCancelBtn"' + (editingId ? '' : ' style="display:none"') + '>Bekor qilish</button></div>'
        + '</form></section>'
        + '<section class="panel cyan-edge"><h3>' + icon('users') + ' Ota-onalar ro\'yxati</h3>'
        + '<p class="panel-subtitle">' + parents.length + ' ta ota-ona</p>'
        + tableHtml(['Ism-familiya', 'ID', 'Telefon', 'Farzandlar', 'Amallar'],
          parents.map(function (p) {
            return '<tr><td><strong>' + esc(p.full_name) + '</strong></td>'
              + '<td>' + esc(p.username || '-') + '</td>'
              + '<td>' + esc(p.phone || '-') + '</td>'
              + '<td class="muted">' + esc((p.children || []).map(function (c) { return c.full_name; }).join(', ') || '-') + '</td>'
              + '<td><div class="actions">'
              + '<button type="button" class="edit-btn" data-action="edit" data-id="' + p.id + '" title="Tahrirlash">' + icon('pencil') + '</button>'
              + '<button type="button" class="edit-btn" data-action="show-credential" data-id="' + p.id + '" title="Parolni ko‘rish" aria-label="Parolni ko‘rish">' + icon('eye') + '</button>'
              + '<button type="button" class="edit-btn" data-action="print-card" data-id="' + p.id + '" title="Chop etish" aria-label="Chop etish">' + icon('printer') + '</button>'
              + '<button type="button" class="reset-password-btn" data-action="reset-password" data-id="' + p.id + '" title="Parolni yangilash">' + icon('key-round') + ' Parolni yangilash</button>'
              + '<button type="button" class="delete-btn" data-action="delete" data-id="' + p.id + '" title="O\'chirish">' + icon('trash-2') + '</button>'
              + '</div></td></tr>';
          }), 'Ota-onalar hali yo\'q')
        + '</section></div>';
      E.mountBulkCards(root.querySelector('tbody'), 'parent');
      if (editing) {
        var childIds = (editing.children || []).map(function (c) { return Number(c.id); });
        root.querySelectorAll('input[name="pChildren"]').forEach(function (cb) {
          cb.checked = childIds.indexOf(Number(cb.value)) !== -1;
        });
      }
      refresh();
    }

    async function reload() {
      var res = await E.api('/api/admin/parents');
      parents = (res && res.parents) || [];
      draw();
    }

    root.addEventListener('submit', async function (e) {
      if (e.target.id !== 'parentForm') return;
      e.preventDefault();
      var box = root.querySelector('#parentError');
      hideError(box);
      var payload = {
        first_name: val('pFirst').trim(),
        last_name: val('pLast').trim(),
        phone: val('pPhone').trim(),
        student_ids: checkedValues(e.target, 'pChildren'),
      };
      if (!payload.first_name || !payload.last_name) {
        return showError(box, 'Ism va familiyani to‘ldiring.');
      }
      try {
        var res = editingId
          ? await E.api('/api/admin/parents/' + editingId, { method: 'PUT', body: payload })
          : await E.api('/api/admin/parents', { method: 'POST', body: payload });
        E.toast(editingId ? 'Ota-ona yangilandi' : 'Ota-ona hisobi yaratildi');
        editingId = null;
        await reload();
        if (res && res.password && res.parent) await E.openAccessCard('parent',res.parent.id,false);
      } catch (err) { showError(box, errText(err)); }
    });

    root.addEventListener('click', async function (e) {
      if (e.target.closest('#parentCancelBtn')) { editingId = null; draw(); return; }
      var btn = e.target.closest('button[data-action]');
      if (!btn) return;
      var id = Number(btn.getAttribute('data-id'));
      var p = parents.find(function (x) { return Number(x.id) === id; });
      if (!p) return;
      if (btn.getAttribute('data-action') === 'edit') {
        editingId = id;
        draw();
      } else if (btn.getAttribute('data-action') === 'show-credential' || btn.getAttribute('data-action') === 'print-card') {
        await E.openAccessCard('parent',id,btn.getAttribute('data-action') === 'show-credential');
      } else if (btn.getAttribute('data-action') === 'reset-password') {
        await E.resetAccessCard('parent',id,p.full_name);
      } else if (btn.getAttribute('data-action') === 'delete') {
        if (!confirm('"' + p.full_name + '" hisobini o\'chirishni tasdiqlaysizmi?')) return;
        try {
          await E.api('/api/admin/parents/' + id, { method: 'DELETE' });
          E.toast('Ota-ona o\'chirildi');
          await reload();
        } catch (err) { E.toast(errText(err), true); }
      }
    });

    draw();
  }

  // =========================================================
  // TO'LOV JADVALI
  // =========================================================
  function paymentsTable(payments, admin) {
    return tableHtml(['O\'quvchi', 'Oy', 'Miqdor', 'To\'langan', 'Qarzdorlik', 'Muddat', 'To\'lov tarixi'],
      payments.map(function (p) {
        var historyRows = (p.history || []).map(function (h) {
          return '<div class="muted" style="font-size:11px;margin-top:3px">+ ' + esc(money(h.amount)) + ' so\'m · '
            + esc(E.fmtTimestamp(h.paid_at)) + (h.note ? ' · ' + esc(h.note) : '') + '</div>';
        }).join('');
        return '<tr><td><strong>' + esc(p.student_name) + '</strong><div class="muted">' + esc(p.student_code || '') + '</div></td>'
          + '<td>' + esc(p.month) + '</td>'
          + '<td>' + esc(money(p.amount)) + '</td>'
          + '<td class="paid">' + esc(money(p.paid_amount)) + '</td>'
          + '<td>' + (p.debt > 0 ? '<span class="badge badge-danger">' + esc(money(p.debt)) + ' so\'m</span>' : '<span class="badge badge-success">To\'langan</span>') + '</td>'
          + '<td class="muted">' + esc(fdate(p.due_date)) + '</td>'
          + '<td>' + (historyRows || '<span class="muted">-</span>')
          + (admin ? '<div class="form-actions" style="margin-top:8px"><button type="button" class="btn btn-cyan btn-small" data-pay-id="' + p.id + '">To\'lov qo\'shish</button></div>' : '')
          + '</td></tr>';
      }), "To'lov yozuvlari yo'q");
  }

  async function adminPayments() {
    var [payRes, studentsRes] = await Promise.all([E.api('/api/payments'), E.api('/api/admin/students')]);
    if (!payRes) return;
    var payments = payRes.payments || [];
    var students = studentsRes.students || [];

    function draw() {
      var total = payments.reduce(function (s, p) { return s + Number(p.amount); }, 0);
      var paid = payments.reduce(function (s, p) { return s + Number(p.paid_amount); }, 0);
      root.innerHTML = '<section class="statistics">'
        + statsCard('wallet', 'Jami hisoblangan', money(total), 'Barcha oylar bo\'yicha', 'purple')
        + statsCard('check', "To'langan", money(paid), 'Haqiqiy to\'lovlar', 'cyan')
        + statsCard('credit-card', 'Qarzdorlik', money(Math.max(0, total - paid)), "To'lanmagan summa", 'purple')
        + statsCard('list', 'Yozuvlar', payments.length, "O'quvchi × oy", 'cyan')
        + '</section>'
        + '<div class="page-grid cols-2" style="margin-top:18px">'
        + '<section class="panel purple-edge"><h3>' + icon('plus') + ' Oylik to\'lov belgilash</h3>'
        + '<p class="panel-subtitle">O\'quvchi, oy, umumiy va to\'langan summani kiriting</p>'
        + '<form id="paymentForm"><div class="form-grid">'
        + '<div class="field full"><label for="payStudent">O\'quvchi</label><select id="payStudent" required>'
        + students.map(function (s) {
          return '<option value="' + s.id + '">' + esc((s.first_name + ' ' + s.last_name).trim() + ' (' + s.student_code + ')') + '</option>';
        }).join('') + '</select></div>'
        + '<div class="field"><label for="payMonth">Oy</label><input id="payMonth" type="month" value="' + monthNow() + '" required></div>'
        + '<div class="field"><label for="payDue">To\'lov muddati</label><input id="payDue" type="date"></div>'
        + '<div class="field"><label for="payAmount">Oylik miqdori (so\'m)</label><input id="payAmount" type="number" min="0" required placeholder="500000"></div>'
        + '<div class="field"><label for="payPaid">To\'langan summa (so\'m)</label><input id="payPaid" type="number" min="0" value="0" required></div>'
        + '</div>' + errorBox('paymentError')
        + '<div class="form-actions"><button type="submit" class="btn">' + icon('save') + ' Saqlash</button></div>'
        + '</form></section>'
        + '<section class="panel cyan-edge"><h3>' + icon('credit-card') + ' To\'lovlar tarixi</h3>'
        + '<p class="panel-subtitle">Har bir to\'lov va qisman to\'lovlar bazada saqlanadi</p>'
        + paymentsTable(payments, true)
        + '</section></div>';
      refresh();
    }

    async function reload() {
      var res = await E.api('/api/payments');
      payments = (res && res.payments) || [];
      draw();
    }

    var submitting = false;
    root.addEventListener('submit', async function (e) {
      if (e.target.id !== 'paymentForm' || submitting) return;
      e.preventDefault();
      var box = root.querySelector('#paymentError');
      var submitBtn = root.querySelector('#paymentForm button[type="submit"]');
      hideError(box);
      try {
        var studentId = Number(val('payStudent'));
        var month = val('payMonth').trim();
        if (!studentId) throw new Error("O'quvchini tanlang.");
        if (!E.isValidMonth(month)) throw E.monthError(month, 'Oy');
        var dueDate = E.checkDate(val('payDue'), "To'lov muddati", false);
        var amount = paymentMoney(val('payAmount'), 'Oylik miqdori', false);
        var paid = paymentMoney(val('payPaid'), "To'langan summa", false);
        if (paid > amount) {
          throw new Error("To'langan summa (" + money(paid) + " so'm) oylik miqdordan (" + money(amount) + " so'm) oshib ketdi. Oylik miqdorni oshiring yoki to'langan summani kamaytiring.");
        }
        submitting = true;
        if (submitBtn) submitBtn.disabled = true;
        await E.api('/api/admin/payments', {
          method: 'POST',
          headers: { 'Idempotency-Key': requestKey() },
          body: {
            student_id: studentId,
            month: month,
            amount: amount,
            paid_amount: paid,
            due_date: dueDate,
          },
        });
        E.toast("To'lov saqlandi");
        await reload();
      } catch (err) { showError(box, err && err.message ? err.message : errText(err)); }
      finally { submitting = false; if (submitBtn) submitBtn.disabled = false; }
    });

    var paying = false;
    root.addEventListener('click', async function (e) {
      var btn = e.target.closest('button[data-pay-id]');
      if (!btn || paying) return;
      var id = Number(btn.getAttribute('data-pay-id'));
      var p = payments.find(function (x) { return Number(x.id) === id; });
      var input = prompt('"' + p.student_name + '" (' + p.month + ') uchun qo\'shimcha to\'lov summasi (so\'m):\nQarzdorlik: ' + p.debt);
      if (input === null) return;
      try {
        var amount = paymentMoney(input, "To'lov summasi", true);
        if (amount > Number(p.debt || 0)) {
          throw new Error("To'lov summasi (" + money(amount) + " so'm) qarzdorlikdan (" + money(p.debt) + " so'm) oshib ketdi. Eng ko'p " + money(p.debt) + " so'm kiritishingiz mumkin.");
        }
        paying = true;
        btn.disabled = true;
        await E.api('/api/admin/payments/' + id + '/pay', {
          method: 'POST',
          headers: { 'Idempotency-Key': requestKey() },
          body: { amount: amount },
        });
        E.toast("To'lov qo'shildi");
        await reload();
      } catch (err) { E.toast(err && err.message ? err.message : errText(err), true); }
      finally { paying = false; btn.disabled = false; }
    });

    draw();
  }

  function viewPayments() {
    return E.api('/api/payments').then(function (res) {
      if (!res) return;
      var payments = res.payments || [];
      var total = payments.reduce(function (s, p) { return s + Number(p.amount); }, 0);
      var paid = payments.reduce(function (s, p) { return s + Number(p.paid_amount); }, 0);
      var debt = Math.max(0, total - paid);
      root.innerHTML = '<section class="statistics">'
        + statsCard('wallet', 'Jami hisoblangan', money(total), 'Sizga tegishli', 'purple')
        + statsCard('check', "To'langan", money(paid), "Haqiqiy to'lovlar", 'cyan')
        + statsCard('credit-card', 'Qarzdorlik', money(debt), debt > 0 ? "To'lanishi kerak" : 'Qarz yo\'q', 'purple')
        + statsCard('calendar', 'Oylar soni', payments.length, "To'lov yozuvlari", 'cyan')
        + '</section>'
        + '<section class="panel" style="margin-top:18px"><h3>' + icon('credit-card') + ' To\'lovlar tarixi</h3>'
        + '<p class="panel-subtitle">Faqat sizga (farzandingizga) tegishli to\'lovlar</p>'
        + paymentsTable(payments, false) + '</section>';
      refresh();
    });
  }

  // =========================================================
  // O'QUVCHI: BAHOLAR VA DAVOMAT
  // =========================================================
  function studentSummary() {
    return E.api('/api/student/summary').then(function (sum) {
      if (!sum) return;
      var st = sum.attendanceStats || {};
      root.innerHTML = '<section class="statistics">'
        + statsCard('star', "O'rtacha baho", sum.averageGrade !== null ? sum.averageGrade : '-', sum.grades.length + ' ta baho', 'purple')
        + statsCard('clipboard-check', 'Davomat foizi', st.percent !== null ? st.percent + '%' : '-', st.total + ' ta kun qayd etilgan', 'cyan')
        + statsCard('check', 'Keldi', st.keldi || 0, 'Darsga qatnashgan', 'purple')
        + statsCard('clock', 'Kechikdi / Kelmadi', (st.kechikdi || 0) + ' / ' + (st.kelmadi || 0), 'Qayd etilgan holatlar', 'cyan')
        + '</section>'
        + '<div class="page-grid cols-2" style="margin-top:18px">'
        + '<section class="panel purple-edge"><h3>' + icon('star') + " Baholarim</h3>"
        + '<p class="panel-subtitle">O\'qituvchi qo\'ygan baholar va izohlar</p>'
        + tableHtml(['Sana', 'Fan', 'Baho', 'Izoh'], (sum.grades || []).map(function (g) {
          return '<tr><td class="muted">' + esc(fdate(g.date)) + '</td><td>' + esc(g.subject) + '</td>'
            + '<td>' + gradePill(g.grade) + '</td><td class="muted">' + esc(g.comment || '-') + '</td></tr>';
        }), 'Hali baho qo\'yilmagan') + '</section>'
        + '<section class="panel cyan-edge"><h3>' + icon('clipboard-check') + ' Davomatim</h3>'
        + '<p class="panel-subtitle">Kelgan, kelmagan va kechikkan kunlar</p>'
        + tableHtml(['Sana', 'Holat', 'Izoh'], (sum.attendance || []).map(function (a) {
          return '<tr><td class="muted">' + esc(fdate(a.date)) + '</td><td>' + statusBadge(a.status) + '</td>'
            + '<td class="muted">' + esc(a.note || '-') + '</td></tr>';
        }), 'Davomat hali qayd etilmagan') + '</section></div>';
      refresh();
    });
  }

  // =========================================================
  // O'QITUVCHI: DAVOMAT
  // =========================================================
  async function teacherAttendance() {
    var [studentsRes, attRes] = await Promise.all([
      E.api('/api/teacher/students'),
      E.api('/api/attendance?date=' + today()),
    ]);
    if (!studentsRes) return;
    var students = studentsRes.students || [];
    var selectedDate = today();
    var attendance = (attRes && attRes.attendance) || [];

    function draw() {
      var byStudent = {};
      attendance.forEach(function (a) { byStudent[Number(a.student_id)] = a; });
      var counted = { keldi: 0, kelmadi: 0, kechikdi: 0 };
      attendance.forEach(function (a) { if (counted[a.status] !== undefined) counted[a.status]++; });

      root.innerHTML = '<div class="form-actions" style="margin:0 0 18px">'
        + '<label for="attDate" style="margin:0;color:var(--muted)">Sana:</label>'
        + '<input id="attDate" type="date" value="' + selectedDate + '" style="width:auto;min-width:180px">'
        + '<button type="button" class="btn btn-ghost btn-small" id="attToday">' + icon('calendar') + ' Bugun</button>'
        + '</div>'
        + '<section class="statistics">'
        + statsCard('check', 'Keldi', counted.keldi, selectedDate, 'cyan')
        + statsCard('x', 'Kelmadi', counted.kelmadi, selectedDate, 'purple')
        + statsCard('clock', 'Kechikdi', counted.kechikdi, selectedDate, 'cyan')
        + statsCard('users', "Biriktirilgan o'quvchilar", students.length, "Faqat o'zingiznikilar", 'purple')
        + '</section>'
        + '<section class="panel" style="margin-top:18px"><h3>' + icon('clipboard-check') + ' Davomatni belgilash</h3>'
        + '<p class="panel-subtitle">Har bir o\'quvchi uchun keldi / kelmadi / kechikdi tanlab, saqlang</p>'
        + '<div class="table-wrap"><table><thead><tr><th>O\'quvchi</th><th>ID</th><th>Guruh</th><th>Holat</th><th>Izoh</th><th></th></tr></thead><tbody>'
        + (students.length ? students.map(function (s) {
          var rec = byStudent[Number(s.id)] || {};
          return '<tr data-student-row="' + s.id + '"><td><strong>' + esc((s.first_name + ' ' + s.last_name).trim()) + '</strong></td>'
            + '<td>' + esc(s.student_code) + '</td><td class="muted">' + esc(s.group_name || '-') + '</td>'
            + '<td><select class="status-select">' + Object.keys(STATUS_LABELS).map(function (k) {
              return '<option value="' + k + '"' + (rec.status === k ? ' selected' : '') + '>' + STATUS_LABELS[k] + '</option>';
            }).join('') + '</select></td>'
            + '<td><input class="att-note" type="text" placeholder="Izoh (ixtiyoriy)" value="' + esc(rec.note || '') + '" style="min-width:170px"></td>'
            + '<td><button type="button" class="btn btn-cyan btn-small" data-save-student="' + s.id + '">Saqlash</button></td></tr>';
        }).join('') : '<tr class="no-results-row"><td colspan="6">Sizga o\'quvchi biriktirilmagan</td></tr>')
        + '</tbody></table></div></section>'
        + '<section class="panel" style="margin-top:18px"><h3>' + icon('list') + ' ' + esc(fdate(selectedDate)) + ' kunlik yozuvlar</h3>'
        + tableHtml(['O\'quvchi', 'Holat', 'Izoh'], attendance.map(function (a) {
          return '<tr><td>' + esc(a.student_name) + '</td><td>' + statusBadge(a.status) + '</td>'
            + '<td class="muted">' + esc(a.note || '-') + '</td></tr>';
        }), 'Bu kunda davomat yozilmagan') + '</section>';
      refresh();
    }

    async function loadDate() {
      var res = await E.api('/api/attendance?date=' + selectedDate);
      attendance = (res && res.attendance) || [];
      draw();
    }

    root.addEventListener('change', async function (e) {
      if (e.target.id === 'attDate') {
        try {
          selectedDate = E.checkDate(e.target.value, 'Sana', false, today());
        } catch (err) {
          E.toast(err.message, true);
          setVal('attDate', selectedDate);
          return;
        }
        await loadDate();
      }
    });

    root.addEventListener('click', async function (e) {
      if (e.target.closest('#attToday')) {
        selectedDate = today();
        setVal('attDate', selectedDate);
        await loadDate();
        return;
      }
      var btn = e.target.closest('button[data-save-student]');
      if (!btn) return;
      var id = Number(btn.getAttribute('data-save-student'));
      var tr = btn.closest('tr');
      try {
        E.checkDate(selectedDate, 'Sana', true);
        await E.api('/api/attendance', {
          method: 'POST',
          body: {
            student_id: id,
            date: selectedDate,
            status: tr.querySelector('.status-select').value,
            note: tr.querySelector('.att-note').value.trim(),
          },
        });
        E.toast('Davomat saqlandi');
        await loadDate();
      } catch (err) { E.toast(errText(err), true); }
    });

    draw();
  }

  // =========================================================
  // O'QITUVCHI: BAHOLAR
  // =========================================================
  async function teacherGrades() {
    var [studentsRes, gradesRes] = await Promise.all([
      E.api('/api/teacher/students'),
      E.api('/api/grades'),
    ]);
    if (!studentsRes) return;
    var students = studentsRes.students || [];
    var grades = (gradesRes && gradesRes.grades) || [];

    function draw() {
      root.innerHTML = '<div class="page-grid cols-2">'
        + '<section class="panel purple-edge"><h3>' + icon('star') + ' Baho qo\'yish</h3>'
        + '<p class="panel-subtitle">Faqat o\'z o\'quvchilaringizga 1–5 oralig\'ida baho va izoh</p>'
        + '<form id="gradeForm"><div class="form-grid">'
        + '<div class="field full"><label for="grStudent">O\'quvchi</label><select id="grStudent" required>'
        + students.map(function (s) {
          return '<option value="' + s.id + '">' + esc((s.first_name + ' ' + s.last_name).trim() + ' (' + s.student_code + ')') + '</option>';
        }).join('') + '</select></div>'
        + '<div class="field"><label for="grSubject">Fan</label><input id="grSubject" required placeholder="Masalan: Matematika"></div>'
        + '<div class="field"><label for="grGrade">Baho (1–5)</label><select id="grGrade">'
        + [5, 4, 3, 2, 1].map(function (n) { return '<option value="' + n + '">' + n + '</option>'; }).join('')
        + '</select></div>'
        + '<div class="field"><label for="grDate">Sana</label><input id="grDate" type="date" value="' + today() + '" required></div>'
        + '<div class="field"><label for="grComment">Izoh</label><input id="grComment" placeholder="Ixtiyoriy izoh"></div>'
        + '</div>' + errorBox('gradeError')
        + '<div class="form-actions"><button type="submit" class="btn">' + icon('plus') + ' Bahoni saqlash</button></div>'
        + '</form></section>'
        + '<section class="panel cyan-edge"><h3>' + icon('list') + ' Qo\'yilgan baholar</h3>'
        + '<p class="panel-subtitle">' + grades.length + ' ta yozuv</p>'
        + tableHtml(['O\'quvchi', 'Fan', 'Baho', 'Izoh', 'Sana', ''], grades.map(function (g) {
          return '<tr><td>' + esc(g.student_name) + '</td><td>' + esc(g.subject) + '</td>'
            + '<td>' + gradePill(g.grade) + '</td><td class="muted">' + esc(g.comment || '-') + '</td>'
            + '<td class="muted">' + esc(fdate(g.date)) + '</td>'
            + '<td><button type="button" class="delete-btn" data-delete-grade="' + g.id + '" style="width:auto;margin:0;padding:7px 10px;border-radius:8px;border:1px solid rgba(255,107,138,0.3);background:var(--danger-soft);color:var(--danger)">' + icon('trash-2') + '</button></td></tr>';
        }), 'Hali baho qo\'yilmagan')
        + '</section></div>';
      refresh();
    }

    async function reload() {
      var res = await E.api('/api/grades');
      grades = (res && res.grades) || [];
      draw();
    }

    root.addEventListener('submit', async function (e) {
      if (e.target.id !== 'gradeForm') return;
      e.preventDefault();
      var box = root.querySelector('#gradeError');
      hideError(box);
      try {
        var gradeDate = E.checkDate(val('grDate'), 'Sana', true);
        await E.api('/api/grades', {
          method: 'POST',
          body: {
            student_id: Number(val('grStudent')),
            subject: val('grSubject').trim(),
            grade: Number(val('grGrade')),
            comment: val('grComment').trim(),
            date: gradeDate,
          },
        });
        E.toast('Baho saqlandi');
        await reload();
      } catch (err) { showError(box, errText(err)); }
    });

    root.addEventListener('click', async function (e) {
      var btn = e.target.closest('button[data-delete-grade]');
      if (!btn) return;
      if (!confirm('Bu bahoni o\'chirishni tasdiqlaysizmi?')) return;
      try {
        await E.api('/api/grades/' + Number(btn.getAttribute('data-delete-grade')), { method: 'DELETE' });
        E.toast('Baho o\'chirildi');
        await reload();
      } catch (err) { E.toast(errText(err), true); }
    });

    draw();
  }

  // =========================================================
  // DARS JADVALI (O'QITUVCHI / O'QUVCHI / OTA-ONA)
  // =========================================================
  function viewSchedule() {
    return E.api('/api/schedule').then(function (res) {
      if (!res) return;
      var lessons = res.schedule || [];
      var days = res.days || DAYS;
      var blocks = days.map(function (name, i) {
        var list = lessons.filter(function (l) { return Number(l.day_of_week) === i + 1; });
        return '<section class="panel ' + (i % 2 ? 'cyan-edge' : 'purple-edge') + '"><h3>' + icon('calendar-days') + ' ' + esc(name) + '</h3>'
          + tableHtml(['Vaqt', 'Fan', 'Guruh', 'Xona', "O'qituvchi"], list.map(function (l) {
            return '<tr><td>' + esc(l.start_time) + ' – ' + esc(l.end_time) + '</td>'
              + '<td><strong>' + esc(l.subject) + '</strong></td>'
              + '<td>' + esc(l.group_name) + '</td>'
              + '<td>' + esc(l.room || '-') + '</td>'
              + '<td class="muted">' + esc(l.teacher_name || '-') + '</td></tr>';
          }), 'Bu kunda dars yo\'q') + '</section>';
      }).join('');
      root.innerHTML = '<section class="panel"><h3>' + icon('calendar') + ' Haftalik dars jadvali</h3>'
        + '<p class="panel-subtitle">' + lessons.length + ' ta dars · Faqat sizga tegishli guruhlar</p></section>'
        + '<div class="page-grid" style="margin-top:18px">' + blocks + '</div>';
      refresh();
    });
  }

  // =========================================================
  // OTA-ONA PANELI
  // =========================================================
  async function parentDashboard() {
    var [meRes, payRes, schedRes] = await Promise.all([
      E.api('/api/parent/me'),
      E.api('/api/payments'),
      E.api('/api/schedule'),
    ]);
    if (!meRes) return;
    var children = meRes.children || [];
    var payments = (payRes && payRes.payments) || [];
    var lessons = (schedRes && schedRes.schedule) || [];
    var debt = payments.reduce(function (s, p) { return s + Number(p.debt || 0); }, 0);

    root.innerHTML = '<section class="statistics">'
      + statsCard('users', 'Farzandlar', children.length, 'Sizga biriktirilgan', 'purple')
      + statsCard('wallet', 'Jami qarzdorlik', money(debt) + ' so\'m', "To'lovlar bo'yicha", 'cyan')
      + statsCard('calendar-days', 'Haftalik darslar', lessons.length, 'Farzand guruhlari', 'purple')
      + statsCard('star', "Baholar soni", children.reduce(function (s, c) { return s + (c.grades || []).length; }, 0), 'Barcha farzandlar', 'cyan')
      + '</section>'
      + '<div class="page-grid cols-2" style="margin-top:18px">'
      + children.map(function (c) {
        var st = c.attendanceStats || {};
        return '<section class="panel purple-edge"><h3>' + icon('graduation-cap') + ' ' + esc(c.full_name) + '</h3>'
          + '<p class="panel-subtitle">' + esc(c.group_name || 'Guruhsiz') + ' · ' + esc(c.student_code) + '</p>'
          + '<div class="info-list">'
          + '<div class="info-item"><small>O\'rtacha baho</small><strong>' + esc(c.averageGrade !== null ? c.averageGrade : '-') + '</strong></div>'
          + '<div class="info-item"><small>Davomat foizi</small><strong>' + esc(st.percent !== null ? st.percent + '%' : '-') + '</strong></div>'
          + '<div class="info-item"><small>Baholar soni</small><strong>' + (c.grades || []).length + '</strong></div>'
          + '<div class="info-item"><small>O\'qituvchi</small><strong>' + esc(c.teacher_name || '-') + '</strong></div>'
          + '</div>'
          + '<div class="form-actions"><a class="btn btn-ghost btn-small" href="/parent/grades">' + icon('star') + ' Baholar va davomat</a>'
          + '<a class="btn btn-ghost btn-small" href="/parent/schedule">' + icon('calendar-days') + ' Jadval</a>'
          + '<a class="btn btn-ghost btn-small" href="/parent/payments">' + icon('wallet') + ' To\'lovlar</a></div>'
          + '</section>';
      }).join('')
      + '</div>'
      + (children.length ? '' : '<section class="panel" style="margin-top:18px"><div class="empty-note">Sizga hali farzand biriktirilmagan. Administratorga murojaat qiling.</div></section>');
    refresh();
  }

  function parentGrades() {
    return E.api('/api/parent/me').then(function (res) {
      if (!res) return;
      var children = res.children || [];
      var active = children.length ? children[0].id : null;

      function draw() {
        var child = children.find(function (c) { return Number(c.id) === Number(active); }) || children[0];
        root.innerHTML = '<div class="tab-bar">' + children.map(function (c) {
          return '<button type="button" data-child="' + c.id + '"' + (child && Number(c.id) === Number(child.id) ? ' class="active"' : '') + '>'
            + esc(c.full_name) + '</button>';
        }).join('') + '</div>'
        + (child ? '<section class="statistics">'
          + statsCard('star', "O'rtacha baho", child.averageGrade !== null ? child.averageGrade : '-', child.full_name, 'purple')
          + statsCard('clipboard-check', 'Davomat foizi', child.attendanceStats && child.attendanceStats.percent !== null ? child.attendanceStats.percent + '%' : '-', 'Qayd etilgan kunlar', 'cyan')
          + statsCard('check', 'Keldi', (child.attendanceStats && child.attendanceStats.keldi) || 0, 'Darsga qatnashgan', 'purple')
          + statsCard('clock', 'Kechikdi / Kelmadi', ((child.attendanceStats && child.attendanceStats.kechikdi) || 0) + ' / ' + ((child.attendanceStats && child.attendanceStats.kelmadi) || 0), 'Qayd etilgan', 'cyan')
          + '</section>'
          + '<div class="page-grid cols-2" style="margin-top:18px">'
          + '<section class="panel purple-edge"><h3>' + icon('star') + ' Baholar</h3>'
          + tableHtml(['Sana', 'Fan', 'Baho', 'Izoh'], (child.grades || []).map(function (g) {
            return '<tr><td class="muted">' + esc(fdate(g.date)) + '</td><td>' + esc(g.subject) + '</td>'
              + '<td>' + gradePill(g.grade) + '</td><td class="muted">' + esc(g.comment || '-') + '</td></tr>';
          }), 'Baholar yo\'q') + '</section>'
          + '<section class="panel cyan-edge"><h3>' + icon('clipboard-check') + ' Davomat</h3>'
          + tableHtml(['Sana', 'Holat', 'Izoh'], (child.attendance || []).map(function (a) {
            return '<tr><td class="muted">' + esc(fdate(a.date)) + '</td><td>' + statusBadge(a.status) + '</td>'
              + '<td class="muted">' + esc(a.note || '-') + '</td></tr>';
          }), 'Davomat yozilmagan') + '</section></div>'
          : '<section class="panel"><div class="empty-note">Biriktirilgan farzand topilmadi.</div></section>');
        refresh();
      }

      root.addEventListener('click', function (e) {
        var btn = e.target.closest('button[data-child]');
        if (!btn) return;
        active = Number(btn.getAttribute('data-child'));
        draw();
      });
      draw();
    });
  }

  // =========================================================
  // PROFIL (BARCHA ROLLAR)
  // =========================================================
  function avatarKey(user) { return 'elite_avatar_' + (user && user.id); }

  function oldAvatar(user) {
    try {
      var v = localStorage.getItem(avatarKey(user));
      return v && /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(v) ? v : '';
    } catch (_) { return ''; }
  }

  async function encodeAvatar(file) {
    if (!file || !/^image\/(?:png|jpeg|webp|gif)$/.test(file.type)) throw new Error('PNG, JPEG, WebP yoki GIF rasm tanlang.');
    if (file.size > 5 * 1024 * 1024) throw new Error('Rasm 5 MB dan katta bo\'lmasligi kerak.');
    var bitmap = await createImageBitmap(file);
    try {
      if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 40000000) throw new Error('Rasm o\'lchami juda katta.');
      var scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
      var canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return { mime_type: 'image/jpeg', data_base64: canvas.toDataURL('image/jpeg', 0.88).split(',')[1] };
    } finally { bitmap.close(); }
  }

  function drawAvatar(el, name, version) {
    E.setAvatar(el, name, version);
    var label = document.createElement('label');
    label.className = 'avatar-upload';
    label.title = 'Rasm yuklash';
    label.innerHTML = icon('camera') + '<input type="file" id="avatarInput" accept="image/png,image/jpeg,image/webp,image/gif">';
    el.appendChild(label);
  }

  async function profilePage() {
    var res = await E.api('/api/profile');
    if (!res) return;
    var p = res.profile;
    var user = E.me || { id: p.id };

    root.innerHTML = '<div class="page-grid cols-2">'
      + '<section class="panel purple-edge"><h3>' + icon('user-round') + ' Profil</h3>'
      + '<p class="panel-subtitle">Shaxsiy ma\'lumotlar va ruxsat etilgan tahrir</p>'
      + '<div class="profile-hero"><div class="avatar-lg" id="profileAvatar"></div>'
      + '<div><h3 style="margin-bottom:4px">' + esc(p.full_name) + '</h3>'
      + '<span class="badge badge-purple">' + esc(E.ROLE_LABELS[p.role] || p.role) + '</span>'
      + '<div class="muted" style="margin-top:8px">ID: ' + esc(p.username) + '</div>'
      + '<div class="form-actions" style="margin-top:8px"><button class="btn btn-ghost btn-small" id="avatarRemove" type="button" hidden>Rasmni olib tashlash</button>'
      + '<button class="btn btn-ghost btn-small" id="avatarMigrate" type="button" hidden>Eski rasmni saqlash</button></div></div></div>'
      + '<div class="info-list">'
      + (p.teacher_code ? '<div class="info-item"><small>O\'qituvchi ID</small><strong>' + esc(p.teacher_code) + '</strong></div>' : '')
      + (p.student_code ? '<div class="info-item"><small>O\'quvchi ID</small><strong>' + esc(p.student_code) + '</strong></div>' : '')
      + (p.salary !== undefined ? '<div class="info-item"><small>Oylik maosh</small><strong>' + esc(money(p.salary)) + ' so\'m</strong></div>' : '')
      + (p.group_name ? '<div class="info-item"><small>Guruh</small><strong>' + esc(p.group_name) + '</strong></div>' : '')
      + (p.teacher_name ? '<div class="info-item"><small>O\'qituvchi</small><strong>' + esc(p.teacher_name) + '</strong></div>' : '')
      + (p.phone ? '<div class="info-item"><small>Telefon</small><strong>' + esc(p.phone) + '</strong></div>' : '')
      + '<div class="info-item"><small>Ro\'yxatdan o\'tgan</small><strong>' + esc(E.fmtTimestamp(p.created_at).slice(0, 10)) + '</strong></div>'
      + '</div></section>'
      + '<section class="panel cyan-edge"><h3>' + icon('pencil') + ' Ma\'lumotlarni tahrirlash</h3>'
      + '<p class="panel-subtitle">Faqat o\'zingizga ruxsat etilgan maydonlar</p>'
      + '<form id="profileForm"><div class="form-grid">'
      + (p.role === 'admin'
        ? '<div class="field"><label for="pfFullName">Ism-familiya</label><input id="pfFullName" value="' + esc(p.full_name) + '" required></div>'
          + '<div class="field"><label for="pfUsername">Login ID</label><input id="pfUsername" value="' + esc(p.username) + '" required></div>'
        : '<div class="field"><label for="pfFirst">Ism</label><input id="pfFirst" value="' + esc(p.first_name || '') + '" required></div>'
          + '<div class="field"><label for="pfLast">Familiya</label><input id="pfLast" value="' + esc(p.last_name || '') + '" required></div>'
          + ((p.phone !== undefined) ? '<div class="field full"><label for="pfPhone">Telefon</label><input id="pfPhone" value="' + esc(p.phone || '') + '"></div>' : ''))
      + '</div>' + errorBox('profileError')
      + '<div class="form-actions"><button type="submit" class="btn">' + icon('save') + ' Saqlash</button></div>'
      + '</form>'
      + (p.children && p.children.length
        ? '<div style="margin-top:20px"><h4 style="font-size:13px;margin-bottom:10px">Biriktirilgan farzandlar</h4>'
          + p.children.map(function (c) {
            return '<div class="info-item" style="margin-bottom:8px"><strong>' + esc(c.full_name) + '</strong> <span class="muted">(' + esc(c.student_code) + ', ' + esc(c.group_name || 'Guruhsiz') + ')</span></div>';
          }).join('') + '</div>'
        : '')
      + '</section></div>';

    var avatar = root.querySelector('#profileAvatar');
    var version = p.avatar_version;
    var busy = false;
    var remove = root.querySelector('#avatarRemove');
    var migrate = root.querySelector('#avatarMigrate');
    function redraw() {
      drawAvatar(avatar, p.full_name, version);
      remove.hidden = !version;
      migrate.hidden = !!version || !oldAvatar(user);
      var input = avatar.querySelector('#avatarInput');
      input.disabled = busy;
      remove.disabled = migrate.disabled = busy;
      input.onchange = function () { if (input.files && input.files[0]) saveAvatar(input.files[0]); };
      refresh();
    }
    async function saveAvatar(file) {
      if (busy) return;
      busy = true; redraw();
      try {
        var payload = await encodeAvatar(file);
        var result = await E.api('/api/profile/avatar', { method: 'PUT', body: payload });
        if (!result) return;
        version = result.avatar_version;
        try { localStorage.removeItem(avatarKey(user)); } catch (_) {}
        await E.loadMe();
        E.toast('Profil rasmi serverda saqlandi');
      } catch (err) { E.toast(err.message || 'Rasmni saqlab bo\'lmadi.', true); }
      finally { busy = false; redraw(); }
    }
    remove.onclick = async function () {
      if (busy || !confirm('Profil rasmini olib tashlaysizmi?')) return;
      busy = true; redraw();
      try {
        var result = await E.api('/api/profile/avatar', { method: 'DELETE' });
        if (!result) return;
        version = null;
        try { localStorage.removeItem(avatarKey(user)); } catch (_) {}
        await E.loadMe();
        E.toast('Profil rasmi olib tashlandi');
      } catch (err) { E.toast(err.message, true); }
      finally { busy = false; redraw(); }
    };
    migrate.onclick = async function () {
      var legacy = oldAvatar(user);
      if (!legacy || busy) return;
      try { await saveAvatar(await (await fetch(legacy)).blob()); }
      catch (err) { E.toast('Eski rasmni o\'qib bo\'lmadi.', true); }
    };
    redraw();

    root.onsubmit = async function (e) {
      if (e.target.id !== 'profileForm') return;
      e.preventDefault();
      var box = root.querySelector('#profileError');
      hideError(box);
      var payload = p.role === 'admin'
        ? { full_name: val('pfFullName').trim(), username: val('pfUsername').trim() }
        : {
          first_name: val('pfFirst').trim(),
          last_name: val('pfLast').trim(),
          phone: root.querySelector('#pfPhone') ? val('pfPhone').trim() : '',
        };
      try {
        await E.api('/api/profile', { method: 'PUT', body: payload });
        E.toast('Profil yangilandi');
        await E.loadMe();
        profilePage();
      } catch (err) { showError(box, errText(err)); }
    };

    refresh();
  }

  // =========================================================
  // SOZLAMALAR (BARCHA ROLLAR)
  // =========================================================
  async function settingsPage() {
    var settings = await E.api('/api/settings');
    if (!settings) return;

    function draw() {
      root.innerHTML = '<div class="page-grid cols-2">'
        + '<section class="panel purple-edge"><h3>' + icon('settings') + ' Ko\'rinish va bildirishnomalar</h3>'
        + '<p class="panel-subtitle">Tanlovlar bazada saqlanib qoladi</p>'
        + '<div class="setting-row"><div><h4>Mavzu rejimi</h4><div class="muted">Dark Neon yoki Light rejimini tanlang</div></div>'
        + '<div class="theme-switch">'
        + '<button type="button" data-theme="dark"' + (settings.theme === 'dark' ? ' class="active"' : '') + '>' + icon('moon') + ' Dark Neon</button>'
        + '<button type="button" data-theme="light"' + (settings.theme === 'light' ? ' class="active"' : '') + '>' + icon('sun') + ' Light</button>'
        + '</div></div>'
        + '<div class="setting-row"><div><h4>Bildirishnomalar</h4><div class="muted">Yangi baho, davomat, to\'lov va dars jadvali o\'zgarishlari haqida xabarlar</div></div>'
        + '<label class="toggle"><input type="checkbox" id="notifyToggle"' + (settings.notifications ? ' checked' : '') + '><span></span></label></div>'
        + '</section>'
        + (document.body.dataset.role === 'admin' ? ''
        + '<section class="panel cyan-edge"><h3>' + icon('key-round') + ' Parolni o\'zgartirish</h3>'
        + '<p class="panel-subtitle">Joriy parolni tasdiqlab, yangi parol o\'rnating</p>'
        + '<form id="passwordForm"><div class="form-grid one-col">'
        + '<div class="field"><label for="curPass">Joriy parol</label><input id="curPass" type="password" required autocomplete="current-password"></div>'
        + '<div class="field"><label for="newPass">Yangi parol</label><input id="newPass" type="password" required minlength="8" autocomplete="new-password"></div>'
        + '<div class="field"><label for="confirmPass">Yangi parolni tasdiqlang</label><input id="confirmPass" type="password" required minlength="8" autocomplete="new-password"></div>'
        + '</div>' + errorBox('passwordError')
        + '<div class="form-actions"><button type="submit" class="btn">' + icon('shield-check') + ' Parolni yangilash</button></div>'
        + '</form></section>' : '<section class="panel cyan-edge"><h3>' + icon('lock-keyhole') + ' Kirish ma’lumotlari</h3><p class="panel-subtitle">Login va parolni faqat administrator boshqaradi. Parol kerak bo‘lsa, administratorga murojaat qiling.</p></section>') + '</div>';
      refresh();
    }

    root.addEventListener('click', async function (e) {
      var btn = e.target.closest('button[data-theme]');
      if (!btn) return;
      var theme = btn.getAttribute('data-theme');
      E.applyTheme(theme);
      settings.theme = theme;
      draw();
      try { await E.api('/api/settings', { method: 'PUT', body: { theme: theme, notifications: settings.notifications } }); }
      catch (err) { E.toast(errText(err), true); }
      E.loadSettings();
    });

    root.addEventListener('change', async function (e) {
      if (e.target.id !== 'notifyToggle') return;
      settings.notifications = e.target.checked;
      try {
        await E.api('/api/settings', { method: 'PUT', body: { theme: settings.theme, notifications: settings.notifications } });
        E.toast('Sozlamalar saqlandi');
      } catch (err) { E.toast(errText(err), true); }
      E.loadSettings();
    });

    root.addEventListener('submit', async function (e) {
      if (e.target.id !== 'passwordForm') return;
      e.preventDefault();
      var box = root.querySelector('#passwordError');
      hideError(box);
      try {
        await E.api('/api/settings/password', {
          method: 'POST',
          body: {
            current_password: val('curPass'),
            new_password: val('newPass'),
            confirm_password: val('confirmPass'),
          },
        });
        e.target.reset();
        E.toast('Parol o\'zgartirildi. Qayta tizimga kiring.');
        setTimeout(function () { window.location.href = '/'; }, 900);
      } catch (err) { showError(box, errText(err)); }
    });

    draw();
  }

  var PAGES = {
    'admin-groups': adminGroups,
    'admin-schedule': adminSchedule,
    'admin-results': adminResults,
    'admin-parents': adminParents,
    'admin-payments': adminPayments,
    'teacher-attendance': teacherAttendance,
    'teacher-grades': teacherGrades,
    'view-schedule': viewSchedule,
    'student-summary': studentSummary,
    'view-payments': viewPayments,
    'parent-dashboard': parentDashboard,
    'parent-grades': parentGrades,
    'profile': profilePage,
    'settings': settingsPage,
    'feat-homework': function () { return window.ELITE_FEATURES['feat-homework'](); },
    'feat-tests': function () { return window.ELITE_FEATURES['feat-tests'](); },
    'feat-messages': function () { return window.ELITE_FEATURES['feat-messages'](); },
    'feat-rating': function () { return window.ELITE_FEATURES['feat-rating'](); },
  };

  function init() {
    bindTopbarFilter();
    var handler = PAGES[page];
    if (!handler) return;
    handler().catch(function (err) {
      root.innerHTML = '<section class="panel"><div class="empty-note">' + esc(errText(err)) + '</div></section>';
      console.error(err);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
