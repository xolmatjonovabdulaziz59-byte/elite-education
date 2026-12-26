(function () {
  var logoutBtn = document.getElementById('logoutBtn');
  var tbody = document.getElementById('myStudentsTbody');
  var searchInput = document.getElementById('studentSearch');
  var errorEl = document.getElementById('panelError');
  var students = [];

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
    return Number(value || 0).toLocaleString('uz-UZ');
  }

  async function api(url) {
    var res = await fetch(url, { headers: { 'Accept': 'application/json' } });
    if (res.status === 401) { window.location.href = '/'; return null; }
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(data.error || 'Xatolik yuz berdi.');
    return data;
  }

  function filtered() {
    var q = searchInput.value.trim().toLowerCase();
    if (!q) return students;
    return students.filter(function (s) {
      var name = ((s.first_name || '') + ' ' + (s.last_name || '')).toLowerCase();
      return (name + ' ' + (s.student_code || '') + ' ' + (s.group_name || '') + ' ' + (s.teacher_name || '')).toLowerCase().indexOf(q) !== -1;
    });
  }

  function render() {
    var list = filtered();
    tbody.innerHTML = '';
    if (!list.length) {
      var tr = document.createElement('tr');
      tr.className = 'no-results-row';
      tr.innerHTML = '<td colspan="5">Ma\'lumot topilmadi</td>';
      tbody.appendChild(tr);
      return;
    }
    list.forEach(function (item, index) {
      var tr = document.createElement('tr');
      tr.innerHTML = ''
        + '<td>' + (index + 1) + '</td>'
        + '<td>' + escapeHtml(((item.first_name || '') + ' ' + (item.last_name || '')).trim()) + '</td>'
        + '<td>' + escapeHtml(item.student_code || '') + '</td>'
        + '<td>' + escapeHtml(item.group_name || '') + '</td>'
        + '<td>' + escapeHtml(item.teacher_name || '') + '</td>';
      tbody.appendChild(tr);
    });
  }

  async function init() {
    var me = await api('/api/me');
    if (!me) return;
    document.getElementById('currentUserLabel').textContent = me.user.full_name || "O'qituvchi";
    document.getElementById('sidebarName').textContent = me.user.full_name || "O'qituvchi";

    var data = await api('/api/teacher/me');
    if (!data) return;
    var p = data.profile || {};
    students = data.students || [];

    document.getElementById('tName').textContent = p.full_name || '-';
    document.getElementById('tCode').textContent = p.teacher_code || '-';
    document.getElementById('tStudentsCount').textContent = String(students.length || p.students_count || 0);
    document.getElementById('tSalary').textContent = formatMoney(p.salary);
    document.getElementById('tPhone').value = p.phone || '';
    document.getElementById('tStatus').value = p.status || '';

    render();
  }

  searchInput.addEventListener('input', render);
  logoutBtn.addEventListener('click', async function (e) {
    e.preventDefault();
    try { await fetch('/api/logout', { method: 'POST' }); } finally { window.location.href = '/'; }
  });

  init().catch(function (err) {
    console.error(err);
    showError("Ma'lumotlarni yuklashda xatolik yuz berdi.");
  });
})();
