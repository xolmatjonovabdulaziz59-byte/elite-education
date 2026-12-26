(function () {
  var logoutBtn = document.getElementById('logoutBtn');
  var tbody = document.getElementById('studentsTbody');
  var form = document.getElementById('studentForm');
  var formTitle = document.getElementById('formTitle');
  var submitBtn = document.getElementById('studentSubmitBtn');
  var cancelBtn = document.getElementById('studentCancelBtn');
  var errorEl = document.getElementById('formError');
  var searchInput = document.getElementById('studentSearch');
  var exportBtn = document.getElementById('studentExportBtn');
  var teacherSelect = document.getElementById('stu-teacher');

  var students = [];
  var teachers = [];
  var editingId = null;

  function showError(message) {
    errorEl.textContent = message || '';
    errorEl.style.display = message ? 'block' : 'none';
  }

  function escapeHtml(value) {
    return String(value || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  async function api(url, options) {
    var res = await fetch(url, Object.assign({
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' }
    }, options || {}));
    if (res.status === 401) { window.location.href = '/'; return null; }
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(data.error || 'Xatolik yuz berdi.');
    return data;
  }

  function setLoading(isLoading) {
    submitBtn.disabled = isLoading;
    submitBtn.innerHTML = isLoading
      ? '<i data-lucide="loader-circle"></i> Saqlanmoqda...'
      : (editingId ? '<i data-lucide="check"></i> Saqlash' : '<i data-lucide="plus"></i> O\'quvchini qo\'shish');
    if (window.lucide) window.lucide.createIcons();
  }

  function resetForm() {
    form.reset();
    editingId = null;
    document.getElementById('studentDbId').value = '';
    formTitle.innerHTML = '<i data-lucide="plus"></i> Yangi o\'quvchi qo\'shish';
    submitBtn.innerHTML = '<i data-lucide="plus"></i> O\'quvchini qo\'shish';
    cancelBtn.style.display = 'none';
    document.getElementById('stu-pass').placeholder = 'Parol kiriting';
    showError('');
    if (window.lucide) window.lucide.createIcons();
  }

  function fillForm(item) {
    editingId = item.id;
    document.getElementById('studentDbId').value = item.id;
    document.getElementById('stu-name').value = item.first_name || '';
    document.getElementById('stu-surname').value = item.last_name || '';
    document.getElementById('stu-id').value = item.student_code || '';
    document.getElementById('stu-pass').value = '';
    document.getElementById('stu-group').value = item.group_name || '';
    teacherSelect.value = item.teacher_name || '';
    formTitle.innerHTML = '<i data-lucide="pencil"></i> O\'quvchini tahrirlash';
    submitBtn.innerHTML = '<i data-lucide="check"></i> Saqlash';
    if (window.lucide) window.lucide.createIcons();
    cancelBtn.style.display = 'inline-block';
    document.getElementById('stu-pass').placeholder = "Yangi parol (ixtiyoriy)";
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function passwordCell(item) {
    var hasPassword = !!item.password;
    var title = hasPassword
      ? "Parolni ko'rsatish"
      : 'Bu hisob uchun parol saqlanmagan (tahrirlashda yangi parol kiriting)';
    return '<td><div class="password-cell">'
      + '<span class="password-value">••••••••</span>'
      + '<button type="button" class="password-eye" data-action="toggle-password" data-id="' + item.id + '" data-visible="false"'
      + (hasPassword ? '' : ' disabled') + ' aria-label="' + title + '" title="' + title + '">'
      + '<i data-lucide="eye"></i></button>'
      + '</div></td>';
  }

  function filteredStudents() {
    var q = searchInput.value.trim().toLowerCase();
    if (!q) return students;
    return students.filter(function (s) {
      return ((s.first_name + ' ' + s.last_name + ' ' + s.student_code + ' ' + s.group_name + ' ' + s.teacher_name).toLowerCase().indexOf(q) !== -1);
    });
  }

  function render() {
    var list = filteredStudents();
    tbody.innerHTML = '';
    if (!list.length) {
      var trEmpty = document.createElement('tr');
      trEmpty.className = 'no-results-row';
      trEmpty.innerHTML = '<td colspan="7">Ma\'lumot topilmadi</td>';
      tbody.appendChild(trEmpty);
      return;
    }

    list.forEach(function (item, index) {
      var tr = document.createElement('tr');
      tr.innerHTML = ''
        + '<td>' + (index + 1) + '</td>'
        + '<td>' + escapeHtml((item.first_name || '') + ' ' + (item.last_name || '')) + '</td>'
        + '<td>' + escapeHtml(item.student_code || '') + '</td>'
        + '<td>' + escapeHtml(item.group_name || '') + '</td>'
        + '<td>' + escapeHtml(item.teacher_name || '-') + '</td>'
        + passwordCell(item)
        + '<td><div class="actions">'
        +   '<button type="button" class="edit-btn" data-action="edit" data-id="' + item.id + '" aria-label="Tahrirlash" title="Tahrirlash"><i data-lucide="pencil"></i></button>'
        +   '<button type="button" class="delete-btn" data-action="delete" data-id="' + item.id + '" aria-label="O\'chirish" title="O\'chirish"><i data-lucide="trash-2"></i></button>'
        + '</div></td>';
      tbody.appendChild(tr);
    });
  }

  async function loadStats() {
    var stats = await api('/api/admin/stats');
    if (!stats) return;
    document.getElementById('statStudents').textContent = String(stats.students || 0);
    document.getElementById('statGroups').textContent = String(stats.groups || 0);
    document.getElementById('statTeachers').textContent = String(stats.teachers || 0);
  }

  async function loadTeacherOptions() {
    var data = await api('/api/admin/teachers');
    if (!data) return;
    teachers = data.teachers || [];
    teacherSelect.innerHTML = '<option value="">O\'qituvchini tanlang</option>';
    teachers.forEach(function (t) {
      var fullName = ((t.first_name || '') + ' ' + (t.last_name || '')).trim();
      var opt = document.createElement('option');
      opt.value = fullName;
      opt.textContent = fullName;
      teacherSelect.appendChild(opt);
    });
    if (editingId) {
      var current = students.find(function (s) { return Number(s.id) === editingId; });
      if (current && current.teacher_name) teacherSelect.value = current.teacher_name;
    }
  }

  async function loadStudents() {
    var data = await api('/api/admin/students');
    if (!data) return;
    students = data.students || [];
    render();
  }

  async function init() {
    var me = await api('/api/me');
    if (!me) return;
    document.getElementById('currentUserLabel').textContent = me.user.full_name || 'Administrator';
    document.getElementById('sidebarName').textContent = me.user.full_name || 'Administrator';
    await Promise.all([loadTeacherOptions(), loadStudents(), loadStats()]);
  }

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    showError('');

    var payload = {
      first_name: document.getElementById('stu-name').value.trim(),
      last_name: document.getElementById('stu-surname').value.trim(),
      student_code: document.getElementById('stu-id').value.trim(),
      password: document.getElementById('stu-pass').value,
      group_name: document.getElementById('stu-group').value.trim(),
      teacher_name: teacherSelect.value,
    };

    if (!payload.first_name || !payload.last_name || !payload.student_code || !payload.group_name || (!editingId && !payload.password)) {
      showError("Iltimos, barcha maydonlarni to'ldiring. (Tahrirlashda parol ixtiyoriy)");
      return;
    }

    setLoading(true);
    try {
      if (editingId) {
        await api('/api/admin/students/' + editingId, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await api('/api/admin/students', { method: 'POST', body: JSON.stringify(payload) });
      }
      await Promise.all([loadStudents(), loadStats()]);
      resetForm();
    } catch (err) {
      showError(err.message || 'Saqlashda xatolik.');
    } finally {
      setLoading(false);
    }
  });

  tbody.addEventListener('click', async function (e) {
    var btn = e.target.closest('button[data-action]');
    if (!btn) return;
    var id = Number(btn.getAttribute('data-id'));
    var item = students.find(function (s) { return Number(s.id) === id; });
    if (!item) return;

    if (btn.getAttribute('data-action') === 'toggle-password') {
      var visible = btn.getAttribute('data-visible') === 'true';
      var valueEl = btn.closest('.password-cell').querySelector('.password-value');
      if (visible) {
        valueEl.textContent = '••••••••';
        valueEl.classList.remove('missing');
        btn.innerHTML = '<i data-lucide="eye"></i>';
        btn.setAttribute('aria-label', "Parolni ko'rsatish");
        btn.setAttribute('title', "Parolni ko'rsatish");
      } else {
        valueEl.textContent = item.password || 'Saqlanmagan';
        valueEl.classList.toggle('missing', !item.password);
        btn.innerHTML = '<i data-lucide="eye-off"></i>';
        btn.setAttribute('aria-label', 'Parolni yashirish');
        btn.setAttribute('title', 'Parolni yashirish');
      }
      btn.setAttribute('data-visible', visible ? 'false' : 'true');
      if (window.lucide) window.lucide.createIcons();
      return;
    }

    if (btn.getAttribute('data-action') === 'edit') {
      fillForm(item);
      return;
    }

    if (btn.getAttribute('data-action') === 'delete') {
      var name = ((item.first_name || '') + ' ' + (item.last_name || '')).trim() || "Bu o'quvchi";
      if (!confirm(name + "ni o'chirishni xohlaysizmi?")) return;
      try {
        await api('/api/admin/students/' + id, { method: 'DELETE' });
        if (editingId === id) resetForm();
        await Promise.all([loadStudents(), loadStats()]);
      } catch (err) {
        alert(err.message || "O'chirishda xatolik.");
      }
    }
  });

  searchInput.addEventListener('input', render);
  cancelBtn.addEventListener('click', resetForm);

  exportBtn.addEventListener('click', function () {
    // Ekrandagi jadval tartibi va raqamlash bilan bir xil
    var list = filteredStudents();
    var quote = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    var lines = [['No', 'Ism-familiya', 'ID (login)', 'Guruh', "O'qituvchi", 'Parol'].map(quote).join(';')];
    list.forEach(function (item, index) {
      var cols = [
        String(index + 1),
        ((item.first_name || '') + ' ' + (item.last_name || '')).trim(),
        item.student_code || '',
        item.group_name || '',
        item.teacher_name || '',
        item.password || ''
      ].map(quote);
      lines.push(cols.join(';'));
    });
    var blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'oquvchilar.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });

  logoutBtn.addEventListener('click', async function (e) {
    e.preventDefault();
    try { await fetch('/api/logout', { method: 'POST' }); } finally { window.location.href = '/'; }
  });

  init().catch(function (err) {
    console.error(err);
    showError('Ma\'lumotlarni yuklashda xatolik yuz berdi.');
  });
})();
