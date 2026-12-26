(function () {
  var logoutBtn = document.getElementById('logoutBtn');
  var errorEl = document.getElementById('panelError');

  function showError(message) {
    errorEl.textContent = message || '';
    errorEl.style.display = message ? 'block' : 'none';
  }

  async function api(url) {
    var res = await fetch(url, { headers: { 'Accept': 'application/json' } });
    if (res.status === 401) { window.location.href = '/'; return null; }
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(data.error || 'Xatolik yuz berdi.');
    return data;
  }

  async function init() {
    var me = await api('/api/me');
    if (!me) return;
    document.getElementById('currentUserLabel').textContent = me.user.full_name || "O'quvchi";
    document.getElementById('sidebarName').textContent = me.user.full_name || "O'quvchi";

    var data = await api('/api/student/me');
    if (!data) return;
    var p = data.profile || {};

    document.getElementById('sName').textContent = p.full_name || '-';
    document.getElementById('sCode').textContent = p.student_code || '-';
    document.getElementById('sGroup').textContent = p.group_name || '-';
    document.getElementById('sTeacher').textContent = p.teacher_name || '-';

    document.getElementById('sLogin').value = p.student_code || '';
    document.getElementById('sGroupInput').value = p.group_name || '';
    document.getElementById('sTeacherInput').value = p.teacher_name || '';
  }

  logoutBtn.addEventListener('click', async function (e) {
    e.preventDefault();
    try { await fetch('/api/logout', { method: 'POST' }); } finally { window.location.href = '/'; }
  });

  init().catch(function (err) {
    console.error(err);
    showError("Ma'lumotlarni yuklashda xatolik yuz berdi.");
  });
})();
