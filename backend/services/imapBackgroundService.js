const Imap = require("imap");
const db = require("../db");
const { decrypt } = require("../utils/mailCrypto");
const PROVIDER_IMAP_MAP = require("../utils/providerMap");
const { processActiveMailbox } = require("./processActiveMailbox");
const { logMailEvent } = require("../utils/mailLogger");

const listeners = new Map(); // mailConfigId → imap instance
const reconnectionTimeouts = new Map(); // mailConfigId → timeoutId
const pollingIntervals = new Map(); // mailConfigId → intervalId

// 🔥 POLLING INTERVAL (2 minutes fallback for missed IDLE events)
const POLLING_INTERVAL_MS = 2 * 60 * 1000;

/**
 * 🔥 SEED LAST UID — On first activation, get the current highest UID
 * in the inbox and save it. This prevents reading ALL old emails.
 */
async function seedLastUid(config) {
  return new Promise((resolve, reject) => {
    const password = decrypt(config.encrypted_password);

    let host = config.imap_host;
    let port = config.imap_port;

    if (config.provider !== "custom") {
      const providerCfg = PROVIDER_IMAP_MAP[config.provider];
      if (providerCfg) {
        host = providerCfg.host;
        port = providerCfg.port;
      }
    }

    logMailEvent(config.user_id, config.id, `🌱 Seeding last UID for first-time activation...`, 'info');

    const imap = new Imap({
      user: config.username,
      password,
      host,
      port,
      tls: true,
      authTimeout: 10000,
      tlsOptions: { rejectUnauthorized: false }
    });

    imap.once("ready", () => {
      imap.openBox("INBOX", true, (err, box) => {
        if (err) {
          logMailEvent(config.user_id, config.id, `❌ Failed to open INBOX for UID seeding: ${err.message}`, 'error');
          imap.end();
          return reject(err);
        }

        // Search for ALL UIDs to find the highest one
        imap.search(["ALL"], (searchErr, results) => {
          if (searchErr) {
            logMailEvent(config.user_id, config.id, `❌ UID search failed during seeding: ${searchErr.message}`, 'error');
            imap.end();
            return reject(searchErr);
          }

          const maxUid = results && results.length > 0
            ? Math.max(...results)
            : 0;

          logMailEvent(config.user_id, config.id, `🌱 Inbox has ${results?.length || 0} emails. Seeding last_uid = ${maxUid}. Only future emails will be processed.`, 'success');

          // Save the max UID to DB
          db.query(
            `UPDATE mail_configs SET last_uid = ? WHERE id = ?`,
            [maxUid, config.id]
          ).then(() => {
            imap.end();
            resolve(maxUid);
          }).catch(dbErr => {
            imap.end();
            reject(dbErr);
          });
        });
      });
    });

    imap.once("error", (err) => {
      logMailEvent(config.user_id, config.id, `❌ IMAP connection error during UID seeding: ${err.message}`, 'error');
      reject(err);
    });

    imap.connect();
  });
}

function startImapListenerForConfig(config) {
  if (listeners.has(config.id)) {
    console.log("🟡 Listener already running:", config.email);
    return;
  }

  // Clear any pending reconnection
  if (reconnectionTimeouts.has(config.id)) {
    clearTimeout(reconnectionTimeouts.get(config.id));
    reconnectionTimeouts.delete(config.id);
  }

  const password = decrypt(config.encrypted_password);

  let host = config.imap_host;
  let port = config.imap_port;

  if (config.provider !== "custom") {
    const providerCfg = PROVIDER_IMAP_MAP[config.provider];
    if (providerCfg) {
      host = providerCfg.host;
      port = providerCfg.port;
    }
  }

  logMailEvent(config.user_id, config.id, `🔌 Starting IMAP listener connection for ${config.email}...`, 'info');
  
  const imap = new Imap({
    user: config.username,
    password,
    host,
    port,
    tls: true,
    keepalive: {
      interval: 10000,       // Send keepalive every 10s
      idleInterval: 120000,  // 🔥 Re-enter IDLE every 2 min (was 5 min)
      forceNoop: true
    },
    tlsOptions: { rejectUnauthorized: false }
  });

  imap.once("ready", () => {
    logMailEvent(config.user_id, config.id, `📡 IMAP connection established.`, 'success');

    // 🔥 OPEN BOX IS MANDATORY FOR 'MAIL' EVENT
    imap.openBox("INBOX", false, (err, box) => {
      if (err) {
        logMailEvent(config.user_id, config.id, `❌ Failed to open INBOX folder: ${err.message}`, 'error');
        return;
      }
      logMailEvent(config.user_id, config.id, `📥 INBOX folder opened. Monitoring inbox for new incoming emails...`, 'info');

      // Trigger initial sync after opening box
      setTimeout(async () => {
        logMailEvent(config.user_id, config.id, `⏳ Initiating initial catch-up email sync...`, 'info');
        try {
          await processActiveMailbox({
            userId: config.user_id,
            mailConfigId: config.id
          });
        } catch (err) {
          logMailEvent(config.user_id, config.id, `❌ Initial catch-up email sync failed: ${err.message}`, 'error');
        }
      }, 3000);

      // 🔥 START POLLING FALLBACK — Every 2 minutes, check for new mails
      // This is a safety net in case IDLE events are missed (common on production servers)
      startPollingFallback(config);
    });
  });

  // 🔥 MAIN TRIGGER — IMAP IDLE "mail" event
  imap.on("mail", async (numNew) => {
    logMailEvent(config.user_id, config.id, `📩 Email alert: ${numNew} new email(s) detected via IDLE.`, 'info');

    try {
      await processActiveMailbox({
        userId: config.user_id,
        mailConfigId: config.id
      });
    } catch (err) {
      logMailEvent(config.user_id, config.id, `❌ Background email processing failed: ${err.message}`, 'error');
    }
  });

  imap.once("error", err => {
    logMailEvent(config.user_id, config.id, `❌ IMAP connection error: ${err.message}`, 'error');
    handleImapDisconnect(config, err);
  });

  imap.once("end", () => {
    logMailEvent(config.user_id, config.id, `🔌 IMAP connection disconnected.`, 'info');
    handleImapDisconnect(config);
  });

  imap.connect();
  listeners.set(config.id, imap);
}

/**
 * 🔥 POLLING FALLBACK — Periodically check for new emails
 * in case IMAP IDLE events are silently dropped by the server.
 */
function startPollingFallback(config) {
  // Clear existing polling if any
  if (pollingIntervals.has(config.id)) {
    clearInterval(pollingIntervals.get(config.id));
  }

  const intervalId = setInterval(async () => {
    // Only poll if listener is still active
    if (!listeners.has(config.id)) {
      clearInterval(intervalId);
      pollingIntervals.delete(config.id);
      return;
    }

    try {
      console.log(`🔄 [POLL] Polling fallback triggered for config ${config.id} (${config.email})`);
      await processActiveMailbox({
        userId: config.user_id,
        mailConfigId: config.id
      });
    } catch (err) {
      console.error(`❌ [POLL] Polling fallback error for config ${config.id}:`, err.message);
    }
  }, POLLING_INTERVAL_MS);

  pollingIntervals.set(config.id, intervalId);
}

function handleImapDisconnect(config, err = null) {
  if (listeners.has(config.id)) {
    listeners.delete(config.id);
  }

  // Stop polling fallback
  if (pollingIntervals.has(config.id)) {
    clearInterval(pollingIntervals.get(config.id));
    pollingIntervals.delete(config.id);
  }

  // Clear any concurrent reconnection timers to prevent double loops
  if (reconnectionTimeouts.has(config.id)) {
    clearTimeout(reconnectionTimeouts.get(config.id));
    reconnectionTimeouts.delete(config.id);
  }

  // 🔥 CHECK IF AUTHENTICATION FAILED (PERMANENT ERROR)
  if (err && (err.textCode === 'AUTHENTICATIONFAILED' || err.message?.includes('Invalid credentials') || err.message?.includes('AUTHENTICATIONFAILED'))) {
    logMailEvent(config.user_id, config.id, `🚫 Stopping IMAP listener due to permanent authentication failure: Invalid credentials.`, 'error');
    db.query(
      "UPDATE mail_configs SET status = 'inactive', sync_status = 'failed' WHERE id = ?",
      [config.id]
    ).catch(e => console.error("❌ Failed to update failed status:", e));
    return;
  }

  // Check if it's still active in DB before reconnecting
  db.query("SELECT status FROM mail_configs WHERE id = ?", [config.id])
    .then(([rows]) => {
      if (rows.length && rows[0].status === 'active') {
        logMailEvent(config.user_id, config.id, `🔄 Attempting to re-establish IMAP connection in 10s...`, 'warning');
        const timeoutId = setTimeout(() => {
          startImapListenerForConfig(config);
        }, 10000);
        reconnectionTimeouts.set(config.id, timeoutId);
      }
    })
    .catch(err => {
      console.error("❌ Reconnect check failed:", err);
    });
}

function stopImapListenerForConfig(mailConfigId) {
  // Clear reconnection timeout if exists
  if (reconnectionTimeouts.has(mailConfigId)) {
    clearTimeout(reconnectionTimeouts.get(mailConfigId));
    reconnectionTimeouts.delete(mailConfigId);
  }

  // 🔥 Clear polling interval
  if (pollingIntervals.has(mailConfigId)) {
    clearInterval(pollingIntervals.get(mailConfigId));
    pollingIntervals.delete(mailConfigId);
  }

  const imap = listeners.get(mailConfigId);
  if (imap) {
    try {
      imap.end();
    } catch {}
    listeners.delete(mailConfigId);
    logMailEvent(null, mailConfigId, `🛑 IMAP listener stopped manually.`, 'info');
  }
}

async function startActiveListenersOnBoot() {
  try {
    const [configs] = await db.query(
      `SELECT * FROM mail_configs WHERE status='active'`
    );

    console.log(`🔌 Starting listeners for ${configs.length} active mailboxes...`);
    for (const config of configs) {
      // 🔥 Seed UID if not set (in case server restarted after a fresh config)
      if (!config.last_uid || config.last_uid === 0) {
        try {
          await seedLastUid(config);
        } catch (seedErr) {
          console.error(`❌ UID seeding failed for config ${config.id}:`, seedErr.message);
        }
      }
      startImapListenerForConfig(config);
    }
  } catch (err) {
    console.error("❌ Boot listeners failed:", err);
  }
}

module.exports = {
  startImapListenerForConfig,
  stopImapListenerForConfig,
  startActiveListenersOnBoot,
  seedLastUid
};
