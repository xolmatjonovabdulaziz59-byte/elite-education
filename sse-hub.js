// ELITE EDUCATION — SSE real-time ulanish markazi
// Har bir ulanishda sessiya va ruxsatlar saqlanadi; sessiya bekor qilinganda oqim yopiladi.
const clients = new Map(); // userId -> Set<client>

function removeClient(client) {
  if (client.closed) return;
  client.closed = true;
  const set = clients.get(client.userId);
  if (!set) return;
  set.delete(client);
  if (!set.size) clients.delete(client.userId);
}

function endClient(client, reason) {
  if (client.closed) return;
  try {
    client.res.write('event: session-ended\ndata: ' + JSON.stringify({ reason: reason || 'session-invalid' }) + '\n\n');
    client.res.end();
  } catch (err) { /* ulanish allaqachon yopilgan */ }
  removeClient(client);
}

async function isClientValid(client) {
  if (client.closed) return false;
  if (typeof client.validate === 'function') {
    try { return Boolean(await client.validate()); }
    catch (err) { return false; }
  }
  return true;
}

function addClient(info) {
  // Eski chaqiruv shakli: addClient(userId, res)
  const opts = (info && typeof info === 'object' && info.res) ? info : { userId: info, res: arguments[1] };
  const uid = Number(opts.userId);
  const res = opts.res;
  if (!Number.isInteger(uid) || uid <= 0 || !res) return () => {};
  const client = {
    userId: uid,
    res,
    sessionId: opts.sessionId || null,
    authVersion: Number(opts.authVersion || 0),
    role: opts.role || null,
    permissions: opts.permissions || { user_id: uid, role: opts.role || null },
    validate: typeof opts.validate === 'function' ? opts.validate : null,
    heartbeatCallback: typeof opts.onHeartbeat === 'function' ? opts.onHeartbeat : null,
    closed: false,
  };
  let set = clients.get(uid);
  if (!set) {
    set = new Set();
    clients.set(uid, set);
  }
  set.add(client);
  const remove = () => removeClient(client);
  remove.client = client;
  return remove;
}

async function publishToUser(userId, event, data, options) {
  const uid = Number(userId);
  const set = clients.get(uid);
  if (!set || !set.size) return 0;
  const payload = 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';
  let sent = 0;
  for (const client of [...set]) {
    if (!(await isClientValid(client))) { endClient(client, 'session-invalid'); continue; }
    // Ruxsat tekshiruvi: agar caller ruxsat filtrini bersa, faqat mos ulanishga yuboriladi
    if (options && typeof options.allow === 'function' && !options.allow(client)) continue;
    try {
      client.res.write(payload);
      sent++;
    } catch (err) {
      removeClient(client);
    }
  }
  if (!set.size) clients.delete(uid);
  return sent;
}

async function publishToUsers(userIds, event, data, options) {
  const seen = new Set();
  let sent = 0;
  for (const uid of userIds || []) {
    const n = Number(uid);
    if (!Number.isInteger(n) || n <= 0 || seen.has(n)) continue;
    seen.add(n);
    sent += await publishToUser(n, event, data, options);
  }
  return sent;
}

function closeSessionConnections(sessionId, reason) {
  if (!sessionId) return 0;
  let closed = 0;
  for (const set of clients.values()) {
    for (const client of [...set]) {
      if (client.sessionId === sessionId) { endClient(client, reason); closed++; }
    }
  }
  return closed;
}

function closeUserConnections(userId, reason, exceptSessionId) {
  const uid = Number(userId);
  const set = clients.get(uid);
  if (!set || !set.size) return 0;
  let closed = 0;
  for (const client of [...set]) {
    if (exceptSessionId && client.sessionId === exceptSessionId) continue;
    endClient(client, reason);
    closed++;
  }
  if (!set.size) clients.delete(uid);
  return closed;
}

function checkHeartbeats() {
  for (const set of clients.values()) {
    for (const client of [...set]) {
      Promise.resolve(isClientValid(client)).then((ok) => {
        if (!ok) endClient(client, 'session-invalid');
        else if (client.heartbeatCallback) client.heartbeatCallback(client);
      });
    }
  }
}

function clientCount() {
  let total = 0;
  for (const set of clients.values()) total += set.size;
  return total;
}

module.exports = {
  addClient,
  isClientValid,
  endClient,
  publishToUser,
  publishToUsers,
  closeSessionConnections,
  closeUserConnections,
  checkHeartbeats,
  clientCount,
};
