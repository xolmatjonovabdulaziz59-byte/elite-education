(function () {
  var logoutBtn = document.getElementById('logoutBtn');
  var chartEl = document.getElementById('studentTrendChart');
  var recentBody = document.getElementById('recentStudentsTbody');

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDate(value) {
    var parts = String(value || '').slice(0, 10).split('-');
    if (parts.length !== 3) return '-';
    return parts[2] + '.' + parts[1] + '.' + parts[0];
  }

  async function api(url) {
    var res = await fetch(url, { headers: { 'Accept': 'application/json' } });
    if (res.status === 401) { window.location.href = '/'; return null; }
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(data.error || 'Xatolik');
    return data;
  }

  // Faqat bazadan kelgan trend ma'lumotlari bilan chiziqli grafik chizish
  function renderChart(trend) {
    var points = Array.isArray(trend) ? trend : [];
    if (!points.length) return;

    var width = 640;
    var height = 240;
    var padL = 38;
    var padR = 14;
    var padT = 16;
    var padB = 30;
    var plotW = width - padL - padR;
    var plotH = height - padT - padB;

    var maxCount = points.reduce(function (max, p) { return Math.max(max, Number(p.count || 0)); }, 0);
    var yMax = Math.max(4, Math.ceil(maxCount / 2) * 2);
    var baseline = padT + plotH;

    var coords = points.map(function (p, i) {
      var x = points.length === 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW;
      var y = baseline - (Number(p.count || 0) / yMax) * plotH;
      return { x: x, y: y, date: p.date, count: Number(p.count || 0) };
    });

    var svg = '<svg class="chart-svg" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="O\'quvchilar soni dinamikasi">'
      + '<defs><linearGradient id="trendArea" x1="0" y1="0" x2="0" y2="1">'
      + '<stop offset="0%" stop-color="#00E5FF" stop-opacity="0.32"/>'
      + '<stop offset="100%" stop-color="#00E5FF" stop-opacity="0"/>'
      + '</linearGradient></defs>';

    var ticks = 4;
    for (var t = 0; t <= ticks; t++) {
      var value = Math.round((yMax / ticks) * t);
      var gy = baseline - (t / ticks) * plotH;
      svg += '<line class="chart-grid" x1="' + padL + '" y1="' + gy + '" x2="' + (width - padR) + '" y2="' + gy + '"/>';
      svg += '<text class="chart-label" x="' + (padL - 8) + '" y="' + (gy + 4) + '" text-anchor="end">' + value + '</text>';
    }

    var linePath = coords.map(function (c, i) {
      return (i === 0 ? 'M' : 'L') + c.x.toFixed(1) + ' ' + c.y.toFixed(1);
    }).join(' ');
    var areaPath = linePath
      + ' L' + coords[coords.length - 1].x.toFixed(1) + ' ' + baseline
      + ' L' + coords[0].x.toFixed(1) + ' ' + baseline + ' Z';

    svg += '<path d="' + areaPath + '" fill="url(#trendArea)"/>';
    svg += '<path class="chart-line" d="' + linePath + '"/>';

    coords.forEach(function (c, i) {
      var last = i === coords.length - 1;
      var title = formatDate(c.date) + ': ' + c.count + " o'quvchi";
      svg += '<circle class="chart-dot' + (last ? ' chart-dot-last' : '') + '" cx="' + c.x.toFixed(1) + '" cy="' + c.y.toFixed(1) + '" r="' + (last ? 5 : 3.6) + '"><title>' + title + '</title></circle>';
      svg += '<text class="chart-label" x="' + c.x.toFixed(1) + '" y="' + (height - 8) + '" text-anchor="middle">' + formatDate(c.date).slice(0, 5) + '</text>';
    });

    svg += '</svg>';
    chartEl.innerHTML = svg;
  }

  function renderRecentStudents(students) {
    var list = Array.isArray(students) ? students : [];
    recentBody.innerHTML = '';
    if (!list.length) {
      var tr = document.createElement('tr');
      tr.className = 'no-results-row';
      tr.innerHTML = '<td colspan="4">Hozircha o\'quvchi yo\'q</td>';
      recentBody.appendChild(tr);
      return;
    }

    list.forEach(function (s) {
      var tr = document.createElement('tr');
      tr.innerHTML = ''
        + '<td>' + escapeHtml(((s.first_name || '') + ' ' + (s.last_name || '')).trim()) + '</td>'
        + '<td>' + escapeHtml(s.student_code || '') + '</td>'
        + '<td>' + escapeHtml(s.group_name || '-') + '</td>'
        + '<td class="recent-date">' + escapeHtml(formatDate(s.created_at)) + '</td>';
      recentBody.appendChild(tr);
    });
  }

  async function init() {
    try {
      var me = await api('/api/me');
      if (!me) return;
      document.getElementById('currentUserLabel').textContent = me.user.full_name || 'Administrator';
      document.getElementById('sidebarName').textContent = me.user.full_name || 'Administrator';

      var stats = await api('/api/admin/stats');
      if (!stats) return;
      document.getElementById('statStudents').textContent = String(stats.students || 0);
      document.getElementById('statTeachers').textContent = String(stats.teachers || 0);
      document.getElementById('statGroups').textContent = String(stats.groups || 0);
      document.getElementById('statSalary').textContent = Number(stats.teacherSalary || 0).toLocaleString('uz-UZ');

      var activity = await api('/api/admin/activity');
      if (!activity) return;
      renderChart(activity.trend);
      renderRecentStudents(activity.recentStudents);
    } catch (err) {
      console.error(err);
    }
  }

  logoutBtn.addEventListener('click', async function (e) {
    e.preventDefault();
    try {
      await fetch('/api/logout', { method: 'POST' });
    } finally {
      window.location.href = '/';
    }
  });

  init();
})();
