# ELITE Education — saqlash va joylash
- `npm start`: odatda mahalliy SQLite, data/elite.db. Mahalliy va internetdagi bazalar alohida.
- Render: maxfiy Environment Variables orqali ELITE_DATABASE_URL (PostgreSQL, sslmode=verify-full), ELITE_CREDENTIAL_KEY (barqaror alohida shifrlash kaliti), ELITE_REQUIRE_POSTGRES=1. Baza ulanishi ishlamasa, server SQLite'ga yashirin o‘tmaydi.
- SESSION_SECRET va ELITE_ADMIN_PASSWORD maxfiy qoladi. ELITE_CREDENTIAL_KEY ni yo‘qotish yoki o‘zgartirish avvalgi kartochka parollarini ko‘rishni buzadi; zaxira oling.
- Profil rasmlari va yangi yuklangan fayllar bazada saqlanadi; eski mahalliy fayllar uchun kiritilgan eski yo‘l saqlanadi.
- GitHub’da faqat kod, .env.example va testlar. .env, data, shaxsiy ma’lumotlar va ulanish URLlari hech qachon yuborilmaydi.
- PostgreSQL sintetik sinov: `node scripts/test-postgres.js`. Test Neon ishlab chiqarish bazasiga tegmaydi.
- SQLite snapshot import: ELITE_DATABASE_URL ni maxfiy muhitda o‘rnating, so‘ng `node scripts/migrate-sqlite-to-postgres.js snapshot.db --confirm-empty-target [old-upload-directory]`. Target yangi va bo‘sh bo‘lishi shart; eski baza o‘qish rejimida. Importdan oldin zaxiralarni tekshiring va credential key'ni saqlang.
- Bepul hostingda xizmat vaqtincha uxlab qolishi mumkin; PostgreSQL ma’lumotlari alohida saqlanadi. Neon bepul tarifining saqlash va foydalanish limitlariga rioya qiling. Muhim ma’lumotlarni muntazam zaxiralang.

