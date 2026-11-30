const clients = new Map(); // userId -> [res, res]

function addClient(userId, res) {
  const key = String(userId); // 🔥 NORMALIZE TO STRING
  console.log("🟢 [SSE] Client connected for user:", key);

  if (!clients.has(key)) {
    clients.set(key, []);
  }

  clients.get(key).push(res);
}

function removeClient(userId, res) {
  const key = String(userId); // 🔥 NORMALIZE TO STRING
  console.log("🔴 [SSE] Client disconnected for user:", key);

  const userClients = clients.get(key) || [];

  const updated = userClients.filter(c => c !== res);

  if (updated.length > 0) {
    clients.set(key, updated);
  } else {
    clients.delete(key);
  }
}
function emitToUser(userId, event, data) {
  const key = String(userId); // 🔥 NORMALIZE TO STRING
  const userClients = clients.get(key);

  console.log("📡 [SSE] Emit attempt:", {
    userId: key,
    event,
    clients: userClients?.length || 0,
    data
  });

  if (!userClients || userClients.length === 0) {
    console.log("⚠️ [SSE] No active client for user:", key);
    return;
  }

  userClients.forEach(client => {
    try {
      client.write(`event: ${event}\n`);
      client.write(`data: ${JSON.stringify(data)}\n\n`);
    } catch (writeErr) {
      console.error("❌ [SSE] Write error:", writeErr.message);
    }
  });

  console.log("✅ [SSE] Event sent to user:", key);
}
module.exports = {
  addClient,
  removeClient,
  emitToUser
};
