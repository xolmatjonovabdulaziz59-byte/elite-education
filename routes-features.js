// ELITE EDUCATION — yangi bo'limlar API (barcha ruxsatlar server tomonida)
const F = require('./features-db');
const SSE = require('./sse-hub');
const { getAuthVersion } = require('./db');

function registerFeatureRoutes(app, deps) {
  const { requireRole, requireAnyRole, requireAuth, handleDbError } = deps;
  const user = (req) => req.session.user;
  const safeErr = (res, err, fallback) => {
    if (err && err.status === 403) return res.status(403).json({ error: err.message });
    if (err && err.status === 404) return res.status(404).json({ error: err.message });
    if (err && err.status === 400 || err && err.status === 409) return res.status(err.status).json({ error: err.message });
    return handleDbError(res, err, fallback);
  };

  // ---------- Real-voqt SSE oqimi (har bir ulanishning sessiya va ruxsatlari saqlanadi) ----------
  app.get('/api/events', requireAuth, (req, res) => {
    const s = user(req);
    const uid = s.id;
    const sessionId = req.sessionID;
    const permissions = {
      user_id: uid,
      role: s.role,
      auth_version: Number(s.authVersion || 0),
      can_messages: s.role === 'teacher' || s.role === 'parent',
      my_teacher_id: F.myTeacherId(uid),
      my_parent_id: F.myParentId(uid),
    };
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    const remove = SSE.addClient({
      userId: uid,
      res,
      sessionId,
      authVersion: permissions.auth_version,
      role: s.role,
      permissions,
      validate: () => new Promise((resolve) => {
        req.sessionStore.get(sessionId, (err, sess) => {
          if (err || !sess || !sess.user || Number(sess.user.id) !== Number(uid)) return resolve(false);
          if (Number(sess.user.authVersion || 0) !== permissions.auth_version) return resolve(false);
          if (getAuthVersion(uid) !== permissions.auth_version) return resolve(false);
          resolve(true);
        });
      }),
    });
    const client = remove.client;
    res.write('retry: 1000\n');
    res.write('event: connected\ndata: ' + JSON.stringify({ user_id: uid, ts: Date.now() }) + '\n\n');
    const heartbeat = setInterval(() => {
      Promise.resolve(SSE.isClientValid(client)).then((ok) => {
        if (!ok) { clearInterval(heartbeat); SSE.endClient(client, 'session-invalid'); return; }
        try { res.write(': ping\n\n'); }
        catch (err) { clearInterval(heartbeat); remove(); }
      });
    }, 20000);
    const cleanup = () => { clearInterval(heartbeat); remove(); };
    res.on('close', cleanup);
    req.on('error', cleanup);
  });

  // ---------- Bildirishnomalar ----------
  app.get('/api/notifications', requireAuth, (req, res) => {
    try { res.json(F.listNotifications(user(req).id, req.query.limit)); }
    catch (err) { handleDbError(res, err, 'Bildirishnomalarni olishda xatolik.'); }
  });
  app.post('/api/notifications/:id/read', requireAuth, (req, res) => {
    try {
      const ok = F.markNotificationRead(user(req).id, Number(req.params.id));
      if (!ok) return res.status(404).json({ error: 'Bildirishnoma topilmadi.' });
      res.json({ ok: true, unread: F.listNotifications(user(req).id, 100).unread });
    } catch (err) { handleDbError(res, err, 'Bildirishnomani belgilashda xatolik.'); }
  });
  app.post('/api/notifications/read-all', requireAuth, (req, res) => {
    try {
      const changed = F.markAllNotificationsRead(user(req).id);
      res.json({ ok: true, changed, unread: 0 });
    } catch (err) { handleDbError(res, err, 'Bildirishnomalarni belgilashda xatolik.'); }
  });

  // ---------- Himoyalangan fayllar ----------
  app.get('/api/files/:id', requireAuth, (req, res) => {
    try {
      const found = F.getUploadForUser(req.params.id, user(req));
      if (!found) return res.status(403).json({ error: 'Faylga ruxsat yo\'q yoki topilmadi.' });
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', 'attachment; filename*=UTF-8\'\'' + encodeURIComponent(found.file.original_name));
      res.setHeader('Content-Type', found.file.mime_type || 'application/octet-stream');
      if (found.buffer) return res.send(found.buffer);
      res.sendFile(found.fullPath);
    } catch (err) { handleDbError(res, err, 'Faylni ochishda xatolik.'); }
  });

  // ---------- Uyga vazifalar ----------
  app.get('/api/homework', requireAuth, (req, res) => {
    try {
      const { accessibleGroupIds, listGroups } = require('./db-extended');
      const allowed = accessibleGroupIds(user(req).role, user(req).id);
      const groups = allowed === null ? listGroups() : (allowed.length ? listGroups().filter((g) => allowed.includes(Number(g.id))) : []);
      res.json({
        homework: F.homeworkView(user(req).role, user(req).id, req.query.group_id ? Number(req.query.group_id) : null),
        groups,
      });
    } catch (err) { safeErr(res, err, 'Vazifalarni olishda xatolik.'); }
  });

  app.post('/api/homework', requireRole('teacher'), (req, res) => {
    try {
      const hw = F.createHomework(req.body || {}, user(req).id);
      F.notifyGroupMembers(hw.group_id, 'homework', 'Yangi uyga vazifa', hw.title, '/student/homework');
      res.status(201).json({ ok: true, homework: hw });
    } catch (err) { safeErr(res, err, 'Vazifani yaratishda xatolik.'); }
  });

  app.get('/api/homework/:id/submissions', requireAnyRole(['teacher', 'admin']), (req, res) => {
    try { res.json({ submissions: F.listHomeworkSubmissions(req.params.id, user(req).role, user(req).id) }); }
    catch (err) { safeErr(res, err, 'Topshiriqlarni olishda xatolik.'); }
  });

  app.post('/api/homework/:id/submit', requireRole('student'), (req, res) => {
    try {
      const sub = F.submitHomework(req.params.id, user(req).id, req.body || {});
      res.json({ ok: true, submission: sub });
    } catch (err) { safeErr(res, err, 'Vazifani topshirishda xatolik.'); }
  });

  app.post('/api/homework/submissions/:id/review', requireRole('teacher'), (req, res) => {
    try {
      const sub = F.reviewHomework(req.params.id, user(req).id, req.body || {});
      res.json({ ok: true, submission: sub });
    } catch (err) { safeErr(res, err, 'Vazifani tekshirishda xatolik.'); }
  });

  // ---------- Testlar va imtihonlar ----------
  app.get('/api/tests', requireAuth, (req, res) => {
    try { res.json({ tests: F.listTests(user(req).role, user(req).id) }); }
    catch (err) { safeErr(res, err, 'Testlarni olishda xatolik.'); }
  });

  app.get('/api/tests/results', requireAnyRole(['admin', 'parent']), (req, res) => {
    try { res.json({ results: F.testResultsForRole(user(req).role, user(req).id, req.query.test_id ? Number(req.query.test_id) : null) }); }
    catch (err) { safeErr(res, err, 'Natijalarni olishda xatolik.'); }
  });

  app.post('/api/tests', requireRole('teacher'), (req, res) => {
    try {
      const test = F.createTest(req.body || {}, user(req).id);
      F.notifyGroupMembers(test.group_id, 'test', 'Yangi test', `${test.title} — ${test.time_limit_min} daqiqa, ${test.max_score} ball`, '/student/tests');
      res.status(201).json({ ok: true, test });
    } catch (err) { safeErr(res, err, 'Testni yaratishda xatolik.'); }
  });

  app.get('/api/tests/:id', requireAuth, (req, res) => {
    try { res.json({ test: F.getTestDetail(req.params.id, user(req).role, user(req).id) }); }
    catch (err) { safeErr(res, err, 'Testni olishda xatolik.'); }
  });

  app.post('/api/tests/:id/start', requireRole('student'), (req, res) => {
    try { res.json(F.startTest(req.params.id, user(req).id)); }
    catch (err) { safeErr(res, err, 'Testni boshlashda xatolik.'); }
  });

  app.post('/api/tests/attempts/:id/submit', requireRole('student'), (req, res) => {
    try { res.json(F.submitTest(req.params.id, user(req).id, (req.body || {}).answers)); }
    catch (err) { safeErr(res, err, 'Testni topshirishda xatolik.'); }
  });

  // ---------- Xabarlar ----------
  app.get('/api/messages/threads', requireAnyRole(['teacher', 'parent']), (req, res) => {
    try {
      res.json({
        threads: F.messageThreads(user(req).role, user(req).id),
        unread: F.unreadMessagesCount(user(req).role, user(req).id),
        my_teacher_id: F.myTeacherId(user(req).id),
        my_parent_id: F.myParentId(user(req).id),
      });
    }
    catch (err) { safeErr(res, err, 'Chatlarni olishda xatolik.'); }
  });

  app.get('/api/messages/unread', requireAnyRole(['teacher', 'parent']), (req, res) => {
    try { res.json({ unread: F.unreadMessagesCount(user(req).role, user(req).id) }); }
    catch (err) { safeErr(res, err, 'Xabarlarni olishda xatolik.'); }
  });

  app.get('/api/messages/:teacherId/:parentId', requireAnyRole(['teacher', 'parent']), (req, res) => {
    try {
      const teacherId = Number(req.params.teacherId);
      const parentId = Number(req.params.parentId);
      const result = F.getMessages(teacherId, parentId, user(req).role, user(req).id);
      const readMessages = result.read_ids.length
        ? result.messages.filter((m) => result.read_ids.includes(Number(m.id)))
        : [];
      if (readMessages.length) F.markMessageNotificationsRead(user(req).id, readMessages);
      // Yuboruvchida "O'qildi" belgisi SSE orqali darhol yangilanadi
      SSE.publishToUsers(F.messageParticipants(teacherId, parentId), 'messages-read', {
        teacher_id: teacherId,
        parent_id: parentId,
        read_by: user(req).id,
        read_ids: result.read_ids,
      }, { allow: (c) => c.permissions.can_messages === true });
      res.json({ messages: result.messages, read_ids: result.read_ids });
    } catch (err) { safeErr(res, err, 'Xabarlar tarixini olishda xatolik.'); }
  });

  app.post('/api/messages/:teacherId/:parentId', requireAnyRole(['teacher', 'parent']), (req, res) => {
    try {
      const teacherId = Number(req.params.teacherId);
      const parentId = Number(req.params.parentId);
      const idem = req.get('Idempotency-Key') || (req.body || {}).idempotency_key;
      const message = F.sendMessage(teacherId, parentId, user(req).role, user(req).id, (req.body || {}).body, idem);
      const payload = Object.assign({}, message, {
        sender_name: user(req).full_name,
        sender_role: user(req).role,
      });
      // Takroriy yuborishda yangi xabar/SSE hodisasi yaratilmaydi
      if (!message.duplicate) {
        // Faqat shu chat ishtirokchilariga (o'qituvchi + ota-ona) real-vaqtda yuboriladi
        SSE.publishToUsers(F.messageParticipants(teacherId, parentId), 'message', payload,
          { allow: (c) => c.permissions.can_messages === true });
      }
      res.status(201).json({ ok: true, message: payload });
    } catch (err) { safeErr(res, err, 'Xabarni yuborishda xatolik.'); }
  });

  // ---------- Reyting va yutuqlar ----------
  app.get('/api/rating', requireAuth, (req, res) => {
    try { res.json(F.getRating(user(req).role, user(req).id, req.query.group_id ? Number(req.query.group_id) : null)); }
    catch (err) { safeErr(res, err, 'Reytingni olishda xatolik.'); }
  });
}

module.exports = { registerFeatureRoutes };
