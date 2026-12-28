(function () {
  var logoutBtn = document.getElementById('logoutBtn');
  var tbody = document.getElementById('teachersTbody');
  var form = document.getElementById('teacherForm');
  var formTitle = document.getElementById('formTitle');
  var submitBtn = document.getElementById('teacherSubmitBtn');
  var cancelBtn = document.getElementById('teacherCancelBtn');
  var errorEl = document.getElementById('formError');
  var searchInput = document.getElementById('teacherSearch');
  var exportBtn = document.getElementById('teacherExportBtn');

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

  function formatMoney(value) {
    var n = Number(value || 0);
    return n.toLocaleString('uz-UZ');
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
      : (editingId ? '<i data-lucide="check"></i> Saqlash' : '<i data-lucide="plus"></i> O\'qituvchi qo\'shish');
    if (window.lucide) window.lucide.createIcons();
  }

  function resetForm() {
    form.reset();
    editingId = null;
    document.getElementById('teacherDbId').value = '';
    formTitle.innerHTML = '<i data-lucide="plus"></i> Yangi o\'qituvchi qo\'shish';
    submitBtn.innerHTML = '<i data-lucide="plus"></i> O\'qituvchi qo\'shish';
    cancelBtn.style.display = 'none';
    document.getElementById('tch-pass').placeholder = 'Avtomatik yaratiladi';
    showError('');
    if (window.lucide) window.lucide.createIcons();
  }

  function fillForm(item) {
    editingId = item.id;
    document.getElementById('teacherDbId').value = item.id;
    document.getElementById('tch-name').value = item.first_name || '';
    document.getElementById('tch-surname').value = item.last_name || '';
    document.getElementById('tch-phone').value = item.phone || '';
    document.getElementById('tch-id').value = item.teacher_code || '';
    document.getElementById('tch-pass').value = '';
    document.getElementById('tch-salary').value = item.salary || 0;
    document.getElementById('tch-students').value = item.students_count || 0;
    formTitle.innerHTML = '<i data-lucide="pencil"></i> O\'qituvchini tahrirlash';
    submitBtn.innerHTML = '<i data-lucide="check"></i> Saqlash';
    if (window.lucide) window.lucide.createIcons();
    cancelBtn.style.display = 'inline-block';
    document.getElementById('tch-pass').placeholder = 'Avtomatik yaratiladi';
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function filteredTeachers() {
    var q = searchInput.value.trim().toLowerCase();
    if (!q) return teachers;
    return teachers.filter(function (t) {
      return ((t.first_name + ' ' + t.last_name + ' ' + t.phone + ' ' + t.teacher_code + ' ' + t.status).toLowerCase().indexOf(q) !== -1);
    });
  }

  function render() {
    var list = filteredTeachers();
    tbody.innerHTML = '';
    if (!list.length) {
      var trEmpty = document.createElement('tr');
      trEmpty.className = 'no-results-row';
      trEmpty.innerHTML = '<td colspan="8">Ma\'lumot topilmadi</td>';
      tbody.appendChild(trEmpty);
      window.ELITE.mountBulkCards(tbody, 'teacher');
      return;
    }

    list.forEach(function (item, index) {
      var tr = document.createElement('tr');
      tr.innerHTML = ''
        + '<td>' + (index + 1) + '</td>'
        + '<td>' + escapeHtml((item.first_name || '') + ' ' + (item.last_name || '')) + '</td>'
        + '<td>' + escapeHtml(item.phone || '') + '</td>'
        + '<td>' + escapeHtml(item.teacher_code || '') + '</td>'
        + '<td>' + escapeHtml(String(item.students_count || 0)) + '</td>'
        + '<td>' + escapeHtml(formatMoney(item.salary)) + '</td>'
        + '<td><span class="paid">' + escapeHtml(item.status || 'Faol') + '</span></td>'
        + '<td><div class="actions">'
        +   '<button type="button" class="edit-btn" data-action="edit" data-id="' + item.id + '" aria-label="Tahrirlash" title="Tahrirlash"><i data-lucide="pencil"></i></button>'
        +   '<button type="button" class="edit-btn" data-action="show-credential" data-id="' + item.id + '" aria-label="Parolni ko‘rish" title="Parolni ko‘rish"><i data-lucide="eye"></i></button>'
        +   '<button type="button" class="edit-btn" data-action="print-card" data-id="' + item.id + '" aria-label="Kirish kartochkasi" title="Kirish kartochkasi"><i data-lucide="printer"></i></button>'
        +   '<button type="button" class="reset-password-btn" data-action="reset-password" data-id="' + item.id + '" aria-label="Parolni yangilash" title="Parolni yangilash"><i data-lucide="key-round"></i> Parolni yangilash</button>'
        +   '<button type="button" class="delete-btn" data-action="delete" data-id="' + item.id + '" aria-label="O\'chirish" title="O\'chirish"><i data-lucide="trash-2"></i></button>'
        + '</div></td>';
      tbody.appendChild(tr);
    });
    window.ELITE.mountBulkCards(tbody, 'teacher');
    if (window.lucide) window.lucide.createIcons();
  }

  async function loadStats() {
    var stats = await api('/api/admin/stats');
    if (!stats) return;
    document.getElementById('statTeachers').textContent = String(stats.teachers || 0);
    document.getElementById('statStudents').textContent = String(stats.students || 0);
    document.getElementById('statSalary').textContent = formatMoney(stats.teacherSalary || 0);
  }

  async function loadTeachers() {
    var data = await api('/api/admin/teachers');
    if (!data) return;
    teachers = data.teachers || [];
    render();
  }

  async function init() {
    var me = await api('/api/me');
    if (!me) return;
    document.getElementById('currentUserLabel').textContent = me.user.full_name || 'Administrator';
    document.getElementById('sidebarName').textContent = me.user.full_name || 'Administrator';
    await Promise.all([loadTeachers(), loadStats()]);
  }

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    showError('');

    var payload = {
      first_name: document.getElementById('tch-name').value.trim(),
      last_name: document.getElementById('tch-surname').value.trim(),
      phone: document.getElementById('tch-phone').value.trim(),
      salary: document.getElementById('tch-salary').value,
      students_count: document.getElementById('tch-students').value,
      status: 'Faol'
    };

    if (!payload.first_name || !payload.last_name || !payload.phone || payload.salary === '' || payload.students_count === '') {
      showError("Iltimos, barcha maydonlarni to'ldiring.");
      return;
    }

    setLoading(true);
    try {
      var res = editingId
        ? await api('/api/admin/teachers/' + editingId, { method: 'PUT', body: JSON.stringify(payload) })
        : await api('/api/admin/teachers', { method: 'POST', body: JSON.stringify(payload) });
      document.getElementById('tch-pass').value = '';
      await Promise.all([loadTeachers(), loadStats()]);
      resetForm();
      if (res && res.password && res.teacher) await window.ELITE.openAccessCard('teacher', res.teacher.id, false);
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
    var item = teachers.find(function (t) { return Number(t.id) === id; });
    if (!item) return;

    if (btn.getAttribute('data-action') === 'edit') {
      fillForm(item);
      return;
    }

    if (btn.getAttribute('data-action') === 'show-credential' || btn.getAttribute('data-action') === 'print-card') {
      await window.ELITE.openAccessCard('teacher', id, btn.getAttribute('data-action') === 'show-credential'); return;
    }
    if (btn.getAttribute('data-action') === 'reset-password') {
      await window.ELITE.resetAccessCard('teacher', id, ((item.first_name || '') + ' ' + (item.last_name || '')).trim()); return;
    }

    if (btn.getAttribute('data-action') === 'delete') {
      var name = ((item.first_name || '') + ' ' + (item.last_name || '')).trim() || "Bu o'qituvchi";
      if (!confirm(name + "ni o'chirishni xohlaysizmi? (Login hisobi ham o'chadi)")) return;
      try {
        await api('/api/admin/teachers/' + id, { method: 'DELETE' });
        if (editingId === id) resetForm();
        await Promise.all([loadTeachers(), loadStats()]);
      } catch (err) {
        alert(err.message || "O'chirishda xatolik.");
      }
    }
  });

  searchInput.addEventListener('input', render);
  cancelBtn.addEventListener('click', resetForm);

  exportBtn.addEventListener('click', function () {
    // Parollar eksport qilinmaydi
    var list = filteredTeachers();
    var quote = window.ELITE.csvCell;
    var lines = [['No', 'Ism-familiya', 'Telefon', 'ID (login)', "O'quvchilar soni", 'Oylik maosh', 'Holati'].map(quote).join(';')];
    list.forEach(function (item, index) {
      var cols = [
        String(index + 1),
        ((item.first_name || '') + ' ' + (item.last_name || '')).trim(),
        item.phone || '',
        item.teacher_code || '',
        String(item.students_count || 0),
        String(item.salary || 0),
        item.status || 'Faol'
      ].map(quote);
      lines.push(cols.join(';'));
    });
    var blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'oqituvchilar.csv';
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
    showError("Ma'lumotlarni yuklashda xatolik yuz berdi.");
  });
})();
