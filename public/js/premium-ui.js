(function () {
  function drawIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  function initSidebar() {
    var toggle = document.querySelector('.menu-toggle');
    var close = document.querySelector('.sidebar-close');
    var sidebar = document.querySelector('.sidebar');
    var backdrop = document.querySelector('.sidebar-backdrop');
    if (!toggle || !sidebar || !backdrop) return;

    function setOpen(open) {
      sidebar.classList.toggle('open', open);
      backdrop.classList.toggle('show', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      document.body.style.overflow = open ? 'hidden' : '';
    }

    toggle.addEventListener('click', function () { setOpen(!sidebar.classList.contains('open')); });
    if (close) close.addEventListener('click', function () { setOpen(false); });
    backdrop.addEventListener('click', function () { setOpen(false); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') setOpen(false);
    });
    window.addEventListener('resize', function () {
      if (!window.matchMedia('(max-width: 1023px)').matches) setOpen(false);
    });
  }

  function initTopbar() {
    var bell = document.getElementById('notificationBtn');
    var menu = document.getElementById('notificationsMenu');
    if (bell && menu) {
      bell.addEventListener('click', function (e) {
        e.stopPropagation();
        var open = menu.classList.toggle('open');
        bell.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      document.addEventListener('click', function (e) {
        if (!menu.contains(e.target) && !bell.contains(e.target)) {
          menu.classList.remove('open');
          bell.setAttribute('aria-expanded', 'false');
        }
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
          menu.classList.remove('open');
          bell.setAttribute('aria-expanded', 'false');
        }
      });
    }

    var topSearch = document.getElementById('topbarSearch');
    if (!topSearch) return;
    var pageSearch = document.querySelector('#studentSearch, #teacherSearch');
    var box = document.createElement('div');
    box.className = 'elite-search-menu';
    box.hidden = true;
    box.setAttribute('aria-label', 'Mos bo‘limlar');
    topSearch.parentElement.appendChild(box);
    topSearch.setAttribute('autocomplete', 'off');
    var navLinks = Array.from(document.querySelectorAll('.sidebar nav a[href^="/"]'));
    function normalized(value) {
      return String(value || '').toLowerCase().replace(/[‘’ʻʼ`]/g, "'");
    }
    function eligibleRows() {
      var root = document.querySelector('main');
      if (!root || pageSearch) return [];
      var rows = Array.from(root.querySelectorAll('tbody tr')).filter(function (tr) {
        return !tr.classList.contains('no-results-row') && !tr.querySelector('td[colspan]');
      });
      // Never filter an in-progress test or a test's individual questions.
      if (!root.querySelector('#testRunForm, #testBackBtn')) {
        rows = rows.concat(Array.from(root.querySelectorAll('.feat-list > .feat-card, .chat-thread')).filter(function(el) {
          return !el.closest('#testRunForm');
        }));
      }
      return rows;
    }
    function applySearch() {
      var q = normalized(topSearch.value.trim());
      eligibleRows().forEach(function (row) {
        row.toggleAttribute('data-elite-search-hidden', Boolean(q && normalized(row.textContent).indexOf(q) === -1));
      });
    }
    function navSuggestions() {
      var q = normalized(topSearch.value.trim());
      box.replaceChildren();
      if (!q) { box.hidden = true; return; }
      var matches = navLinks.filter(function (link) {
        return normalized(link.textContent).indexOf(q) !== -1;
      });
      matches.forEach(function (link) {
        var result = document.createElement('a');
        result.href = link.getAttribute('href');
        result.textContent = link.textContent.trim();
        box.appendChild(result);
      });
      if (!matches.length && !eligibleRows().length && !pageSearch) {
        var message = document.createElement('p');
        message.textContent = 'Mos bo‘lim topilmadi.';
        box.appendChild(message);
      }
      box.hidden = !box.childElementCount;
    }
    topSearch.addEventListener('input', function () {
      if (pageSearch && pageSearch.value !== topSearch.value) {
        pageSearch.value = topSearch.value;
        pageSearch.dispatchEvent(new Event('input', { bubbles: true }));
      }
      applySearch(); navSuggestions();
    });
    if (pageSearch) pageSearch.addEventListener('input', function () {
      if (topSearch.value !== pageSearch.value) topSearch.value = pageSearch.value;
    });
    topSearch.addEventListener('focus', navSuggestions);
    document.addEventListener('click', function(e) {
      if (!topSearch.parentElement.contains(e.target)) box.hidden = true;
    });
    topSearch.addEventListener('keydown', function(e) {
      if (e.key === 'Escape') box.hidden = true;
      if (e.key === 'Enter' && !box.hidden && box.querySelector('a')) {
        e.preventDefault(); box.querySelector('a').click();
      }
    });
    // Dynamic table/feature redraws retain the current query.
    var root = document.querySelector('main');
    if (root && typeof MutationObserver !== 'undefined') {
      var scheduled = false;
      new MutationObserver(function(changes) {
        if (!topSearch.value || scheduled || !changes.some(function(m) {
          return m.target.nodeType === 1 && !m.target.closest('.topbar-actions');
        })) return;
        scheduled = true;
        requestAnimationFrame(function() { scheduled = false; applySearch(); });
      }).observe(root, {childList: true, subtree: true});
    }

  }

  // Add labels to simple tables without copying controls or replacing rows.
  function labelTables(scope) {
    var tables = [];
    if (scope.matches && scope.matches('table')) tables.push(scope);
    if (scope.querySelectorAll) tables = tables.concat(Array.from(scope.querySelectorAll('table')));
    tables.forEach(function(table) {
      if (!table.closest('main') || !table.tHead || table.tHead.rows.length !== 1) return;
      var headers = Array.from(table.tHead.rows[0].cells);
      if (headers.some(function(cell) { return cell.colSpan !== 1 || cell.rowSpan !== 1; })) return;
      var labels = headers.map(function(cell) { return cell.textContent.trim(); });
      var rows = Array.from(table.tBodies).flatMap(function(body) { return Array.from(body.rows); });
      if (rows.some(function(row) {
        return !(row.cells.length === 1 && row.cells[0].colSpan > 1) &&
          (row.cells.length !== headers.length || Array.from(row.cells).some(function(cell) {
            return cell.colSpan !== 1 || cell.rowSpan !== 1;
          }));
      })) return;
      table.classList.add('mobile-card-table');
      table.setAttribute('role', 'table');
      Array.from(table.rows).forEach(function(row) { row.setAttribute('role', 'row'); });
      headers.forEach(function(cell) { cell.setAttribute('role', 'columnheader'); });
      rows.forEach(function(row) {
        Array.from(row.cells).forEach(function(cell, index) {
          cell.setAttribute('role', 'cell');
          if (cell.colSpan > 1) cell.removeAttribute('data-mobile-label');
          else cell.setAttribute('data-mobile-label', cell.classList.contains('bulk-select-cell') ? '' : labels[index] || '');
        });
      });
    });
  }

  function initMobileTables() {
    var main = document.querySelector('main');
    if (!main) return;
    labelTables(main);
    if (typeof MutationObserver === 'undefined') return;
    var queue = new Set();
    new MutationObserver(function(mutations) {
      mutations.forEach(function(m) {
        if (m.target.nodeType === 1) {
          var table = m.target.closest('table');
          if (table) queue.add(table);
        }
        m.addedNodes.forEach(function(node) {
          if (node.nodeType === 1 && (node.matches('table') || node.querySelector('table'))) queue.add(node);
        });
      });
      // Mutation callbacks run before paint; label immediately to avoid a one-frame table shift.
      queue.forEach(function(node) { if (node.isConnected) labelTables(node); });
      queue.clear();
    }).observe(main, {childList: true, subtree: true});
  }

  function init() {
    drawIcons();
    initSidebar();
    initTopbar();
    initMobileTables();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // Dinamik qo'shilgan qatorlar / ikonkalar uchun
  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(function (mutations) {
      var needDraw = false;
      mutations.forEach(function (m) {
        // Render only newly added icon placeholders, not SVGs generated by Lucide.
        if (!m.addedNodes) return;
        m.addedNodes.forEach(function (node) {
          if (!node || node.nodeType !== 1) return;
          if ((node.matches && node.matches('[data-lucide]:not(svg)')) ||
              (node.querySelector && node.querySelector('[data-lucide]:not(svg)'))) {
            needDraw = true;
          }
        });
      });
      if (needDraw) drawIcons();
    }).observe(document.body, { childList: true, subtree: true });
  }
})();
