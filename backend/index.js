// -------- ROUTES --------
const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const documentRoutes = require('./routes/documentRoutes');
const groupsRoutes = require('./routes/groupsRoutes');
const workflowRoutes = require('./routes/workflowRoutes');
const roleRoutes = require('./routes/roleRoutes');
const permissionRoutes = require('./routes/permissionRoutes');
const favRoutes = require('./routes/favRoutes');
const announcementRoutes = require('./routes/announcementRoutes');
const agreementRoutes = require("./routes/agreementRoutes");
const mailConfigRoutes = require('./routes/mailRoutes')
const notificationRoutes = require("./routes/notificationRoutes");
const realtimeRoutes = require("./routes/realtimeRoutes");
const onlyofficeRoutes = require("./routes/onlyofficeRoutes");
const templateRoutes = require("./routes/templateRoutes");

const { initSocket } = require('./socket')
const { startActiveListenersOnBoot } = require('./services/imapBackgroundService')
const { autoDeleteOldTrash } = require('./services/autoDeleteService')
const idValidator = require('./middlewares/idValidator')



// -------- MODELS / DB FUNCTIONS --------
const {
  initializeAllTables,
  // createUsersTable,
  // createDocumentsTable,
  // createFoldersTable,
  // createSharedDocumentsTable,
  // createSharedFoldersTable,
  // createGroupsTables,
  // createVersionsTable,
  // createWorkflowsTable,
  // createWorkflowsActionsTable,
  // createExcelCellEditsTable,
  // createCopyrightTable,
  // createPermissionRolesTable,
  // createRolesTable,
  // createUserRolesTable,
  // createPermissionsTable,
  // createSharedDocumentOpenLogsTable,
  // createAnnouncementsRecipientsTable,
  // createAnnouncementsTable,
  // createAnnouncementsGroups,
  // createDocumentSummary
} = require('./models/User');

module.exports = {
  // routes
  authRoutes,
  userRoutes,
  documentRoutes,
  groupsRoutes,
  workflowRoutes,
  roleRoutes,
  permissionRoutes,
  favRoutes,
  announcementRoutes,
  agreementRoutes,
  mailConfigRoutes,
  notificationRoutes,
  realtimeRoutes,
  onlyofficeRoutes,
  templateRoutes,

  // db / models
  initializeAllTables,
  initSocket,
  startActiveListenersOnBoot,
  autoDeleteOldTrash,
  idValidator
  // createUsersTable,
  // createDocumentsTable,
  // createFoldersTable,
  // createSharedDocumentsTable,
  // createSharedFoldersTable,
  // createGroupsTables,
  // createVersionsTable,
  // createWorkflowsTable,
  // createWorkflowsActionsTable,
  // createExcelCellEditsTable,
  // createCopyrightTable,
  // createPermissionRolesTable,
  // createRolesTable,
  // createUserRolesTable,
  // createPermissionsTable,
  // createSharedDocumentOpenLogsTable,
  // createAnnouncementsRecipientsTable,
  // createAnnouncementsTable,
  // createAnnouncementsGroups,
  // createDocumentSummary
};
