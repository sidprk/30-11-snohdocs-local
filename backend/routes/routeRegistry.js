const authRoutes = require("./authRoutes");
const userRoutes = require("./userRoutes");
const documentRoutes = require("./documentRoutes");
const groupsRoutes = require("./groupsRoutes");
const workflowRoutes = require("./workflowRoutes");
const roleRoutes = require("./roleRoutes");
const permissionRoutes = require("./permissionRoutes");
const favRoutes = require("./favRoutes");
const announcementRoutes = require("./announcementRoutes");
const notificationRoutes = require("./notificationRoutes");
const mailRoutes = require("./mailRoutes");
const realtimeRoutes = require("./realtimeRoutes");
const onlyofficeRoutes = require("./onlyofficeRoutes");
const agreementRoutes = require("./agreementRoutes");
const emailRoutes = require("./emailRoutes");
const approvalRoutes = require("./approvalRoutes");
const templateRoutes = require("./templateRoutes");
const documentTypeRoutes = require("./documentTypeRoutes");

const routeRegistry = [
  { path: "/api/auth", router: authRoutes },
  { path: "/api/users", router: userRoutes },
  { path: "/api/documents", router: documentRoutes },
  { path: "/api/groups", router: groupsRoutes },
  { path: "/api/workflows", router: workflowRoutes },
  { path: "/api/roles", router: roleRoutes },
  { path: "/api/permissions", router: permissionRoutes },
  { path: "/api/favDocs", router: favRoutes },
  { path: "/api/announcements", router: announcementRoutes },
  { path: "/api/notifications", router: notificationRoutes },
  { path: "/api/mailConfigs", router: mailRoutes },
  { path: "/api/realtime", router: realtimeRoutes },
  { path: "/api/onlyoffice", router: onlyofficeRoutes },
  { path: "/api/agreement", router: agreementRoutes },
  { path: "/api/send-email", router: emailRoutes },
  { path: "/api/approvals", router: approvalRoutes },
  { path: "/api/templates", router: templateRoutes },
  { path: "/api/document-types", router: documentTypeRoutes },
];

module.exports = routeRegistry;
