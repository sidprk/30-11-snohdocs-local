const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env"), override: true });

const http = require("http");
const cron = require("node-cron");

const { app } = require("./app");
const { initSocket } = require("./socket");
const { autoDeleteOldTrash } = require("./services/autoDeleteService");
const { initializeAllTables } = require("./models/User");
const { startActiveListenersOnBoot } = require("./services/imapBackgroundService");
const { verifyTransporter } = require("./services/emailService");
const { checkDocumentAlerts } = require("./services/alertCheckerService");
const { processPendingEscalations } = require("./services/escalationService");

const port = process.env.PORT || 4000;

cron.schedule("0 12 * * *", () => {
  autoDeleteOldTrash();
});

cron.schedule("0 9 * * *", () => {
  checkDocumentAlerts();
});

// Run approval escalation check every minuteververerf
cron.schedule("*/1 * * * *", () => {
  processPendingEscalations();
});

const server = http.createServer(app);

initSocket(server);

const startServer = async () => {
  try {
    console.log("Starting database initialization...");

    await initializeAllTables();

    console.log("Database ready. Starting server...");

    verifyTransporter();

    server.listen(port, async () => {
      console.log("Server running on port", port);

      try {
        await startActiveListenersOnBoot();
        console.log("IMAP listeners started.");
      } catch (err) {
        console.error("IMAP boot error:", err.message);
      }

      try {
        await checkDocumentAlerts();
      } catch (alertErr) {
        console.error("Alert boot check error:", alertErr.message);
      }

      try {
        await processPendingEscalations();
        console.log("Escalation check completed on boot.");
      } catch (escErr) {
        console.error("Escalation boot check error:", escErr.message);
      }
    });
  } catch (err) {
    console.error("Fatal startup error:", err);
    process.exit(1);
  }
};

startServer();
