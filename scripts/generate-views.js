// Barcha rollar uchun bir xil Dark Neon ko'rinishdagi sahifalarni yaratadi
const fs = require('fs');
const path = require('path');

const viewsDir = path.join(__dirname, '..', 'views');

const MENUS = {
  admin: [
    ['Boshqaruv paneli', '/admin', 'layout-dashboard'],
    ["O'quvchilar", '/admin/students', 'graduation-cap'],
    ["O'qituvchilar", '/admin/teachers', 'briefcase'],
    ['Guruhlar', '/admin/groups', 'users-round'],
    ['Dars jadvali', '/admin/schedule', 'calendar-days'],
    ['Natijalar', '/admin/results', 'bar-chart-3'],
    ['Vazifalar', '/admin/homework', 'clipboard-list'],
    ['Testlar', '/admin/tests', 'file-check-2'],
    ['Reyting', '/admin/rating', 'trophy'],
    ['Xabarlar', '/admin/messages', 'message-square'],
    ['Ota-onalar', '/admin/parents', 'users'],
    ["To'lovlar", '/admin/payments', 'wallet'],
    ['Profil', '/admin/profile', 'user-round'],
    ['Sozlamalar', '/admin/settings', 'settings'],
  ],
  teacher: [
    ['Boshqaruv paneli', '/teacher', 'layout-dashboard'],
    ['Davomat', '/teacher/attendance', 'clipboard-check'],
    ['Baholar', '/teacher/grades', 'star'],
    ['Dars jadvali', '/teacher/schedule', 'calendar-days'],
    ['Vazifalar', '/teacher/homework', 'clipboard-list'],
    ['Testlar', '/teacher/tests', 'file-check-2'],
    ['Xabarlar', '/teacher/messages', 'message-square'],
    ['Reyting', '/teacher/rating', 'trophy'],
    ['Profil', '/teacher/profile', 'user-round'],
    ['Sozlamalar', '/teacher/settings', 'settings'],
  ],
  student: [
    ['Boshqaruv paneli', '/student', 'layout-dashboard'],
    ['Baholarim', '/student/grades', 'star'],
    ['Davomatim', '/student/attendance', 'clipboard-check'],
    ['Dars jadvali', '/student/schedule', 'calendar-days'],
    ["To'lovlarim", '/student/payments', 'wallet'],
    ['Vazifalar', '/student/homework', 'clipboard-list'],
    ['Testlar', '/student/tests', 'file-check-2'],
    ['Reyting', '/student/rating', 'trophy'],
    ['Profil', '/student/profile', 'user-round'],
    ['Sozlamalar', '/student/settings', 'settings'],
  ],
  parent: [
    ['Boshqaruv paneli', '/parent', 'layout-dashboard'],
    ['Farzand baholari', '/parent/grades', 'star'],
    ['Davomat', '/parent/attendance', 'clipboard-check'],
    ['Dars jadvali', '/parent/schedule', 'calendar-days'],
    ["To'lovlar", '/parent/payments', 'wallet'],
    ['Vazifalar', '/parent/homework', 'clipboard-list'],
    ['Testlar', '/parent/tests', 'file-check-2'],
    ['Xabarlar', '/parent/messages', 'message-square'],
    ['Reyting', '/parent/rating', 'trophy'],
    ['Profil', '/parent/profile', 'user-round'],
    ['Sozlamalar', '/parent/settings', 'settings'],
  ],
};

const ROLE_LABELS = { admin: 'Admin', teacher: "O'qituvchi", student: "O'quvchi", parent: 'Ota-ona' };
const ROLE_INITIALS = { admin: 'A', teacher: "O'", student: "O'", parent: 'O' };

function navHtml(role, active) {
  return MENUS[role].map(([label, href, icon]) =>
    `                <a href="${href}"${href === active ? ' class="active"' : ''}><i data-lucide="${icon}"></i> ${label}</a>`
  ).join('\n');
}

function renderShell({ role, title, subtitle, active, pageKey, extraScripts }) {
  return `<!DOCTYPE html>
<html lang="uz">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${title} | Elite Education</title>
    <link rel="stylesheet" href="/style.css">
</head>
<body data-role="${role}">

    <button type="button" class="menu-toggle" aria-label="Menyuni ochish" aria-expanded="false">
        <i data-lucide="menu"></i>
    </button>
    <div class="sidebar-backdrop"></div>

    <div class="dashboard">

        <aside class="sidebar">
            <button type="button" class="sidebar-close" aria-label="Menyuni yopish">
                <i data-lucide="x"></i>
            </button>
            <div class="admin-logo">
                <div class="logo-mark"><i data-lucide="graduation-cap"></i></div>
                <div>
                    <h2>ELITE</h2>
                    <span>EDUCATION</span>
                </div>
            </div>

            <div class="admin-profile">
                <div class="profile-icon">${ROLE_INITIALS[role]}</div>
                <div>
                    <h4 id="sidebarName">${ROLE_LABELS[role]}</h4>
                    <p>${ROLE_LABELS[role]} paneli</p>
                </div>
            </div>

            <nav>
${navHtml(role, active)}
            </nav>

            <a href="#" class="logout" id="logoutBtn"><i data-lucide="log-out"></i> Chiqish</a>
        </aside>

        <main class="main-content" data-page="${pageKey}">

            <header class="admin-header">
                <div>
                    <h2>${title}</h2>
                    <p>${subtitle}</p>
                </div>

                <div class="topbar-actions">
                    <div class="topbar-search">
                        <i data-lucide="search"></i>
                        <input id="topbarSearch" type="search" placeholder="Qidirish..." aria-label="Qidirish">
                    </div>

                    <div class="notifications-wrap">
                        <button type="button" class="icon-btn" id="notificationBtn" aria-label="Bildirishnomalar" aria-expanded="false">
                            <i data-lucide="bell"></i>
                        </button>
                        <div class="notifications-menu" id="notificationsMenu">
                            <h4>Bildirishnomalar</h4>
                            <p>Hozircha yangi bildirishnoma yo'q.</p>
                        </div>
                    </div>

                    <div class="topbar-profile">
                        <div class="profile-icon">${ROLE_INITIALS[role]}</div>
                        <div>
                            <strong id="currentUserLabel">${ROLE_LABELS[role]}</strong>
                            <small>${ROLE_LABELS[role]}</small>
                        </div>
                    </div>
                </div>
            </header>

            <div id="pageRoot"></div>

        </main>

    </div>

    <script src="/js/lucide.min.js"></script>
    <script src="/js/premium-ui.js"></script>
    <script src="/js/app-core.js"></script>
${extraScripts || '    <script src="/js/pages.js"></script>\n    <script src="/js/password-toggle.js"></script>\n    <script src="/js/features.js"></script>'}
</body>
</html>
`;
}

const PAGES = [
  // Admin
  { role: 'admin', file: 'admin-groups.html', title: 'Guruhlar', subtitle: "Guruh yaratish, o'qituvchi va o'quvchilarni biriktirish", active: '/admin/groups', pageKey: 'admin-groups' },
  { role: 'admin', file: 'admin-schedule.html', title: 'Dars jadvali', subtitle: 'Guruhlar bo\'yicha dars kuni, vaqti, fani va xonasi', active: '/admin/schedule', pageKey: 'admin-schedule' },
  { role: 'admin', file: 'admin-results.html', title: 'Natijalar', subtitle: "Barcha guruhlarning baholari va davomat natijalari", active: '/admin/results', pageKey: 'admin-results' },
  { role: 'admin', file: 'admin-parents.html', title: 'Ota-onalar', subtitle: "Ota-ona hisobi yaratish va farzandiga biriktirish", active: '/admin/parents', pageKey: 'admin-parents' },
  { role: 'admin', file: 'admin-payments.html', title: "To'lovlar", subtitle: "Oylik to'lov, to'langan summa va qarzdorlik", active: '/admin/payments', pageKey: 'admin-payments' },
  { role: 'admin', file: 'admin-profile.html', title: 'Profil', subtitle: "Administrator profili va shaxsiy ma'lumotlar", active: '/admin/profile', pageKey: 'profile' },
  { role: 'admin', file: 'admin-settings.html', title: 'Sozlamalar', subtitle: 'Parol xavfsizligi, mavzu va bildirishnomalar', active: '/admin/settings', pageKey: 'settings' },
  // Teacher
  { role: 'teacher', file: 'teacher-attendance.html', title: 'Davomat', subtitle: "Faqat o'z o'quvchilarining davomatini belgilash", active: '/teacher/attendance', pageKey: 'teacher-attendance' },
  { role: 'teacher', file: 'teacher-grades.html', title: 'Baholar', subtitle: "1–5 oralig'ida baho va izoh qo'yish", active: '/teacher/grades', pageKey: 'teacher-grades' },
  { role: 'teacher', file: 'teacher-schedule.html', title: 'Dars jadvali', subtitle: "O'z guruhlaringizning dars jadvali", active: '/teacher/schedule', pageKey: 'view-schedule' },
  { role: 'teacher', file: 'teacher-profile.html', title: 'Profil', subtitle: "Shaxsiy ma'lumotlar va o'qituvchi ID", active: '/teacher/profile', pageKey: 'profile' },
  { role: 'teacher', file: 'teacher-settings.html', title: 'Sozlamalar', subtitle: 'Parol xavfsizligi, mavzu va bildirishnomalar', active: '/teacher/settings', pageKey: 'settings' },
  // Student
  { role: 'student', file: 'student-grades.html', title: 'Baholarim', subtitle: "Baholar, o'rtacha baho va izohlar", active: '/student/grades', pageKey: 'student-summary' },
  { role: 'student', file: 'student-attendance.html', title: 'Davomatim', subtitle: "Kelgan, kelmagan va kechikkan kunlar", active: '/student/attendance', pageKey: 'student-summary' },
  { role: 'student', file: 'student-schedule.html', title: 'Dars jadvali', subtitle: "O'z guruhining dars jadvali", active: '/student/schedule', pageKey: 'view-schedule' },
  { role: 'student', file: 'student-payments.html', title: "To'lovlarim", subtitle: "Oylik to'lovlar, to'langan summa va qarzdorlik", active: '/student/payments', pageKey: 'view-payments' },
  { role: 'student', file: 'student-profile.html', title: 'Profil', subtitle: "Shaxsiy ma'lumotlar va o'quvchi ID", active: '/student/profile', pageKey: 'profile' },
  { role: 'student', file: 'student-settings.html', title: 'Sozlamalar', subtitle: 'Parol xavfsizligi, mavzu va bildirishnomalar', active: '/student/settings', pageKey: 'settings' },
  // Parent
  { role: 'parent', file: 'parent-dashboard.html', title: 'Boshqaruv paneli', subtitle: "Farzandlaringizning o'quv holati va to'lovlari", active: '/parent', pageKey: 'parent-dashboard' },
  { role: 'parent', file: 'parent-grades.html', title: 'Farzand baholari', subtitle: "Farzandingizning baholari va o'rtacha ko'rsatkichi", active: '/parent/grades', pageKey: 'parent-grades' },
  { role: 'parent', file: 'parent-attendance.html', title: 'Davomat', subtitle: "Farzandingizning davomat foizi va kunlari", active: '/parent/attendance', pageKey: 'parent-grades' },
  { role: 'parent', file: 'parent-schedule.html', title: 'Dars jadvali', subtitle: "Farzandingizning dars jadvali", active: '/parent/schedule', pageKey: 'view-schedule' },
  { role: 'parent', file: 'parent-payments.html', title: "To'lovlar", subtitle: "Farzandingizning to'lovlari va qarzdorligi", active: '/parent/payments', pageKey: 'view-payments' },
  { role: 'parent', file: 'parent-profile.html', title: 'Profil', subtitle: "Shaxsiy ma'lumotlar va biriktirilgan farzandlar", active: '/parent/profile', pageKey: 'profile' },
  { role: 'parent', file: 'parent-settings.html', title: 'Sozlamalar', subtitle: 'Parol xavfsizligi, mavzu va bildirishnomalar', active: '/parent/settings', pageKey: 'settings' },
  // Yangi funksiyalar
  { role: 'admin', file: 'admin-homework.html', title: 'Vazifalar', subtitle: "Barcha guruhlar bo'yicha uyga vazifalar va topshiriqlar", active: '/admin/homework', pageKey: 'feat-homework' },
  { role: 'admin', file: 'admin-tests.html', title: 'Testlar', subtitle: "Barcha testlar va umumiy natijalar", active: '/admin/tests', pageKey: 'feat-tests' },
  { role: 'admin', file: 'admin-rating.html', title: 'Reyting', subtitle: "Guruhlar bo'yicha reyting va yutuqlar", active: '/admin/rating', pageKey: 'feat-rating' },
  { role: 'admin', file: 'admin-messages.html', title: 'Xabarlar', subtitle: "O'qituvchilar va ota-onalar xabarlari", active: '/admin/messages', pageKey: 'feat-messages' },
  { role: 'teacher', file: 'teacher-homework.html', title: 'Vazifalar', subtitle: "O'z guruhlaringizga vazifa bering va javoblarni tekshiring", active: '/teacher/homework', pageKey: 'feat-homework' },
  { role: 'teacher', file: 'teacher-tests.html', title: 'Testlar', subtitle: "Test tuzing, vaqt va ball belgilang, natijalarni ko'ring", active: '/teacher/tests', pageKey: 'feat-tests' },
  { role: 'teacher', file: 'teacher-messages.html', title: 'Xabarlar', subtitle: "Biriktirilgan o'quvchilarning ota-onalari bilan yozishmalar", active: '/teacher/messages', pageKey: 'feat-messages' },
  { role: 'teacher', file: 'teacher-rating.html', title: 'Reyting', subtitle: "Guruh ichidagi reyting va yutuqlar", active: '/teacher/rating', pageKey: 'feat-rating' },
  { role: 'student', file: 'student-homework.html', title: 'Vazifalar', subtitle: "Vazifalarni ko'ring, javob yozing yoki fayl yuklang", active: '/student/homework', pageKey: 'feat-homework' },
  { role: 'student', file: 'student-tests.html', title: 'Testlar', subtitle: "Test ishlang, taymerni kuzating va natijani oling", active: '/student/tests', pageKey: 'feat-tests' },
  { role: 'student', file: 'student-rating.html', title: 'Reyting', subtitle: "O'z o'rningiz, ballaringiz va yutuqlaringiz", active: '/student/rating', pageKey: 'feat-rating' },
  { role: 'parent', file: 'parent-homework.html', title: 'Vazifalar', subtitle: "Farzandingizning vazifa holatini kuzating", active: '/parent/homework', pageKey: 'feat-homework' },
  { role: 'parent', file: 'parent-tests.html', title: 'Testlar', subtitle: "Farzandingizning test natijalari", active: '/parent/tests', pageKey: 'feat-tests' },
  { role: 'parent', file: 'parent-messages.html', title: 'Xabarlar', subtitle: "Farzandingiz o'qituvchisi bilan shaxsiy yozishmalar", active: '/parent/messages', pageKey: 'feat-messages' },
  { role: 'parent', file: 'parent-rating.html', title: 'Reyting', subtitle: "Farzandingizning o'rni, ballari va yutuqlari", active: '/parent/rating', pageKey: 'feat-rating' },
];

for (const p of PAGES) {
  fs.writeFileSync(path.join(viewsDir, p.file), renderShell(p), 'utf8');
}

// Mavjud 5 ta view ga yangi menyu va app-core qo'shish (asosiy tarkib o'zgarishsiz)
const EXISTING = [
  { file: 'admin-dashboard.html', role: 'admin', active: '/admin', scripts: '    <script src="/js/app-core.js"></script>\n    <script src="/js/admin-dashboard.js"></script>\n    <script src="/js/features.js"></script>' },
  { file: 'admin-students.html', role: 'admin', active: '/admin/students', scripts: '    <script src="/js/app-core.js"></script>\n    <script src="/js/admin-students.js"></script>\n    <script src="/js/password-toggle.js"></script>\n    <script src="/js/features.js"></script>' },
  { file: 'admin-teachers.html', role: 'admin', active: '/admin/teachers', scripts: '    <script src="/js/app-core.js"></script>\n    <script src="/js/admin-teachers.js"></script>\n    <script src="/js/password-toggle.js"></script>\n    <script src="/js/features.js"></script>' },
  { file: 'teacher-panel.html', role: 'teacher', active: '/teacher', scripts: '    <script src="/js/app-core.js"></script>\n    <script src="/js/teacher-panel.js"></script>\n    <script src="/js/features.js"></script>' },
  { file: 'student-panel.html', role: 'student', active: '/student', scripts: '    <script src="/js/app-core.js"></script>\n    <script src="/js/student-panel.js"></script>\n    <script src="/js/features.js"></script>' },
];

for (const e of EXISTING) {
  const file = path.join(viewsDir, e.file);
  let html = fs.readFileSync(file, 'utf8');
  html = html.replace(/<nav>[\s\S]*?<\/nav>/, '<nav>\n' + navHtml(e.role, e.active) + '\n            </nav>');
  html = html.replace(/    <script src="\/js\/premium-ui\.js"><\/script>\n[\s\S]*?(?=<\/body>)/, '    <script src="/js/premium-ui.js"></script>\n' + e.scripts + '\n');
  fs.writeFileSync(file, html, 'utf8');
}

console.log('Yaratilgan sahifalar:', PAGES.length, '| Yangilangan:', EXISTING.length);
