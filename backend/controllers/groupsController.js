// controllers/groupsController.js
const db = require("../db");
const { createNotification } = require("../services/notificationService");
const { logActivity } = require("../utils/activityLogger");
const { MODULES, ACTIONS } = require("../helpers/activity");
const { getIO } = require("../socket");


// Create group
exports.createGroup = async (req, res) => {
  const { name } = req.body;
  const createdBy = req.user.userId;

  try {
    // Check for duplicate group name for this user
    const [existingGroup] = await db.query(
      "SELECT id FROM user_groups WHERE name = ? AND created_by = ?",
      [name, createdBy]
    );
    if (existingGroup.length > 0) {
      return res.status(400).json({ message: "Team name already exists." });
    }

    const [result] = await db.query(
      "INSERT INTO user_groups (name, created_by, created_at) VALUES (?, ?, NOW())",
      [name, createdBy]
    );
    // 🔥 ACTIVITY LOG (CREATE GROUP)
    logActivity({
      userId: createdBy,
      module: MODULES.GROUP,
      action: ACTIONS.CREATE,
      entityType: "group",
      entityId: result.insertId,
      description: `Created group "${name}"`,
      newValue: {
        group_name: name,
        created_by: createdBy
      },
      req
    });

    res.status(201).json({
      id: result.insertId,
      name,
      created_by: createdBy,
    });
  } catch (err) {
    console.error("Error creating group:", err);
    res.status(500).json({ message: "Server error" });
  }
};

exports.getMyGroups = async (req, res) => {
  const userId = req.user.userId;
  const userRole = req.user.role;

  try {
    let query = `
      SELECT DISTINCT g.*,
             COALESCE(CONCAT(uc.firstname, ' ', uc.lastname), uc.email, 'Admin') AS creator_name
      FROM user_groups g 
      LEFT JOIN userstable uc ON g.created_by = uc.id
      LEFT JOIN group_members gm ON gm.group_id = g.id
    `;
    let params = [];

    if (userRole !== "Super Admin") {
      query += " WHERE g.created_by = ? OR gm.user_id = ? ";
      params.push(userId, userId);
    }

    query += " ORDER BY g.id DESC";

    const [groups] = await db.query(query, params);

    for (let g of groups) {
      const [members] = await db.query(
        `SELECT u.id,
                u.firstname,
                u.lastname,
                u.email,
                CONCAT(u.firstname, ' ', u.lastname) AS display_name
         FROM group_members gm
         JOIN userstable u ON gm.user_id = u.id
         WHERE gm.group_id = ?`,
        [g.id]
      );

      // ✅ send both ids & names & full details
      g.members = members.map(m => m.id);
      g.memberDetails = members;
      g.memberNames = members.map(m => m.display_name || m.email);
    }

    res.json(groups);

  } catch (err) {
    console.error("Error fetching groups:", err);
    res.status(500).json({ message: "Server error" });
  }
};

exports.getMyGroupsForAnnouncement = async (req, res) => {
  const userId = req.user.userId;
  try {
    const [groups] = await db.query(
      `SELECT DISTINCT g.*
       FROM user_groups g
       LEFT JOIN group_members gm ON gm.group_id = g.id
       WHERE g.created_by = ?
       ORDER BY g.id DESC`,
      [userId]
    );

    console.log("groups", groups);

    // Fetch members for each group
    for (let g of groups) {
      const [members] = await db.query(
        `SELECT u.id,
                u.firstname,
                u.lastname,
                CONCAT(u.firstname, ' ', u.lastname) AS display_name
         FROM group_members gm
         JOIN userstable u ON gm.user_id = u.id
         WHERE gm.group_id = ?`,
        [g.id]
      );

      console.log("members", members);

      g.members = members.map((m) => m.id); // only ids for easier checkbox check
    }

    console.log("groups response ", groups);

    res.json(groups);
  } catch (err) {
    console.error("Error fetching groups:", err);
    res.status(500).json({ message: "Server error" });
  }
};

exports.addMember = async (req, res) => {
  const { groupId, userId } = req.body;

  try {
    await db.query(
      "INSERT INTO group_members (group_id, user_id) VALUES (?, ?)",
      [groupId, userId]
    );

    /* ✅ FETCH GROUP NAME */
    const [[group]] = await db.query(
      "SELECT name FROM user_groups WHERE id = ?",
      [groupId]
    );


    await createNotification({
      user_id: userId, 
      event_type: "GROUP_MEMBER_ADDED",
      reference_id: groupId,
      reference_table: "user_groups",
      title: "Added to Group",
      message: `You were added to group "${group.name}"`
    });
    // 🔥 ACTIVITY LOG (ADD MEMBER TO GROUP)
    logActivity({
      userId: req.user.userId,
      module: MODULES.GROUP,
      action: ACTIONS.CREATE,
      entityType: "group_member",
      description: `Added user ${userId} to group "${group.name}"`,
      newValue: {
        group_id: groupId,
        group_name: group.name,
        added_user_id: userId
      },
      req
    });

    try {
      const io = getIO();
      if (io) {
        io.emit("documentsUpdated");
      }
    } catch (e) {
      console.log("Socket emit error in addMember:", e.message);
    }

    res.json({ message: "Member added successfully" });

  } catch (err) {
    console.error("Error adding member:", err);
    res.status(500).json({ message: "Server error" });
  }
};





exports.addMembers = async (req, res) => {
  const { groupId } = req.params;
  const { userIds } = req.body;

  try {
    /* ✅ GET OLD MEMBERS */
    const [existingRows] = await db.query(
      "SELECT user_id FROM group_members WHERE group_id = ?",
      [groupId]
    );

    const existingUserIds = existingRows.map(r => r.user_id);

    /* ✅ GET GROUP NAME ONCE (IMPORTANT) */
    const [[group]] = await db.query(
      "SELECT name FROM user_groups WHERE id = ?",
      [groupId]
    );

    await db.query("DELETE FROM group_members WHERE group_id = ?", [groupId]);

    if (Array.isArray(userIds) && userIds.length > 0) {
      const values = userIds.map(uid => [groupId, uid]);
      await db.query(
        "INSERT INTO group_members (group_id, user_id) VALUES ?",
        [values]
      );
    }

    const newUserIds = Array.isArray(userIds) ? userIds : [];

    const addedUsers = newUserIds.filter(id => !existingUserIds.includes(id));
    const removedUsers = existingUserIds.filter(id => !newUserIds.includes(id));

    /* ✅ ADDED */
    for (const uid of addedUsers) {
      await createNotification({
        user_id: uid,
        event_type: "GROUP_MEMBER_ADDED",
        reference_id: groupId,
        reference_table: "user_groups",
        title: "Added to Group",
        message: `You were added to group "${group.name}"`
      });
    }

    /* ✅ REMOVED */
    for (const uid of removedUsers) {
      await createNotification({
        user_id: uid,
        event_type: "GROUP_MEMBER_REMOVED",
        reference_id: groupId,
        reference_table: "user_groups",
        title: "Removed from Group",
        message: `You were removed from group "${group.name}"`
      });
    }
    // 🔥 ACTIVITY LOG (UPDATE GROUP MEMBERS)
    let updateDesc = `Updated members of team "${group.name}"`;
    let memberAction = ACTIONS.UPDATE;
    if (addedUsers.length > 0 && removedUsers.length === 0) {
      updateDesc = `Added ${addedUsers.length} member${addedUsers.length > 1 ? "s" : ""} to team "${group.name}"`;
      memberAction = "MEMBER_ADD";
    } else if (removedUsers.length > 0 && addedUsers.length === 0) {
      updateDesc = `Removed ${removedUsers.length} member${removedUsers.length > 1 ? "s" : ""} from team "${group.name}"`;
      memberAction = "MEMBER_REMOVE";
    } else if (addedUsers.length > 0 && removedUsers.length > 0) {
      updateDesc = `Updated members of team "${group.name}" (${addedUsers.length} added, ${removedUsers.length} removed)`;
      memberAction = "MEMBER_UPDATE";
    }

    logActivity({
      userId: req.user.userId,
      module: MODULES.GROUP,
      action: memberAction,
      entityType: "group",
      entityId: groupId,
      description: updateDesc,
      oldValue: {
        group_id: groupId,
        previous_members: existingUserIds
      },
      newValue: {
        group_id: groupId,
        current_members: newUserIds,
        added_users: addedUsers,
        removed_users: removedUsers
      },
      req
    });

    try {
      const io = getIO();
      if (io) {
        io.emit("documentsUpdated");
      }
    } catch (e) {
      console.log("Socket emit error in addMembers:", e.message);
    }

    res.json({ message: "Group members updated successfully" });

  } catch (err) {
    console.error("Error updating members:", err);
    res.status(500).json({ message: "Server error" });
  }
};


// Get group members
exports.getGroupMembers = async (req, res) => {
  const { groupId } = req.params;
  try {
    const [members] = await db.query(
      `SELECT u.id,
              u.email,
              u.firstname,
              u.lastname,
              CONCAT(u.firstname, ' ', u.lastname) AS display_name
       FROM group_members gm 
       JOIN userstable u ON gm.user_id = u.id
       WHERE gm.group_id = ?`,
      [groupId]
    );
    res.json(members);
  } catch (err) {
    console.error("Error fetching members:", err);
    res.status(500).json({ message: "Server error" });
  }
};

exports.deleteGroup = async (req, res) => {
  const groupId = req.params.id;
  const userId = req.user.userId;

  try {
    const [members] = await db.query(
      "SELECT user_id FROM group_members WHERE group_id = ?",
      [groupId]
    );

    const userRole = req.user.role;
    let groupQuery = "SELECT * FROM user_groups WHERE id = ?";
    let groupParams = [groupId];

    if (userRole !== "Super Admin") {
      groupQuery += " AND created_by = ?";
      groupParams.push(userId);
    }

    const [groupRows] = await db.query(groupQuery, groupParams);

    if (groupRows.length === 0) {
      return res
        .status(404)
        .json({ message: "Group not found or access denied." });
    }

    const memberIds = members.map(m => m.user_id);

    // Delete group shares
    await db.query("DELETE FROM shared_documents WHERE group_id = ?", [groupId]);
    await db.query("DELETE FROM shared_folders WHERE group_id = ?", [groupId]);

    // Delete group members
    await db.query("DELETE FROM group_members WHERE group_id = ?", [groupId]);
    // Delete group itself
    await db.query("DELETE FROM user_groups WHERE id = ?", [groupId]);
    // 🔥 ACTIVITY LOG (DELETE GROUP)
    logActivity({
      userId: userId,
      module: MODULES.GROUP,
      action: ACTIONS.DELETE,
      entityType: "group",
      entityId: groupId,
      description: `Deleted group "${groupRows[0].name}" with ${memberIds.length} member(s)`,
      oldValue: {
        group_name: groupRows[0].name,
        members: memberIds
      },
      newValue: null,
      req
    });

    try {
      const io = getIO();
      if (io) {
        io.emit("documentsUpdated");
      }
    } catch (e) {
      console.log("Socket emit error in deleteGroup:", e.message);
    }

    res.json({ message: "Group deleted successfully." });
  } catch (err) {
    console.error("Error deleting group:", err);
    res.status(500).json({ message: "Server error" });
  }
};

exports.getAllGroupsForAnnouncement = async (req, res) => {
  try {
    const query = "SELECT id, name FROM user_groups ORDER BY name ASC";
    const [groups] = await db.query(query);
    res.json(groups);
  } catch (err) {
    console.error("Error fetching all groups:", err);
    res.status(500).json({ message: "Server error" });
  }
};

/* =========================================================
   GET GROUP ACTIVITY & AUDIT LOGS
========================================================= */
exports.getGroupActivityLogs = async (req, res) => {
  const { groupId } = req.params;
  const userId = req.user.userId;
  const userRole = req.user.role;

  try {
    // 1. Fetch Group and Validate Access
    const [groupRows] = await db.query("SELECT * FROM user_groups WHERE id = ?", [groupId]);
    if (groupRows.length === 0) {
      return res.status(404).json({ message: "Team not found." });
    }
    const group = groupRows[0];

    // Check membership or ownership or super admin
    const [isMember] = await db.query(
      "SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?",
      [groupId, userId]
    );

    if (userRole !== "Super Admin" && group.created_by !== userId && isMember.length === 0) {
      return res.status(403).json({ message: "Access denied. You are not a member of this team." });
    }

    const allLogs = [];
    
    // Safely determine team creation date (never fall back to Date.now() which caused 60-second cutoff)
    let teamCreatedAt = group.created_at ? new Date(group.created_at) : null;
    if (!teamCreatedAt || isNaN(teamCreatedAt.getTime())) {
      const [createLog] = await db.query(
        `SELECT created_at FROM activity_logs 
         WHERE module = 'GROUP' 
           AND (entity_id = ? OR (JSON_VALID(new_value) AND JSON_EXTRACT(new_value, '$.group_id') = ?))
         ORDER BY created_at ASC LIMIT 1`,
        [groupId, groupId]
      );
      if (createLog.length > 0 && createLog[0].created_at) {
        teamCreatedAt = new Date(createLog[0].created_at);
      } else {
        const [earliestShare] = await db.query(
          "SELECT shared_at FROM shared_documents WHERE group_id = ? ORDER BY shared_at ASC LIMIT 1",
          [groupId]
        );
        teamCreatedAt = earliestShare.length > 0 && earliestShare[0].shared_at
          ? new Date(earliestShare[0].shared_at)
          : new Date("2020-01-01T00:00:00.000Z");
      }
    }
    const teamMinTime = new Date(teamCreatedAt.getTime() - 60000); // 1 minute leeway buffer

    // 2. Direct Group Activity Logs (Create, Member add/remove, rename)
    const [groupLogs] = await db.query(
      `SELECT al.id,
              al.created_at,
              al.module,
              al.action,
              al.entity_type,
              al.entity_id,
              al.description,
              al.old_value,
              al.new_value,
              al.user_id AS actor_id,
              COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email, 'System') AS actor_name,
              u.email AS actor_email,
              COALESCE(CONCAT(tu.firstname, ' ', tu.lastname), tu.email) AS target_name
       FROM activity_logs al
       LEFT JOIN userstable u ON al.user_id = u.id
       LEFT JOIN userstable tu ON al.target_user_id = tu.id
       WHERE al.module = 'GROUP'
         AND (
           al.entity_id = ?
           OR (JSON_VALID(al.new_value) AND JSON_EXTRACT(al.new_value, '$.group_id') = ?)
           OR (JSON_VALID(al.old_value) AND JSON_EXTRACT(al.old_value, '$.group_id') = ?)
         )
         AND al.created_at >= ?
       ORDER BY al.created_at DESC`,
      [groupId, groupId, groupId, teamMinTime]
    );

    groupLogs.forEach((l) => {
      allLogs.push({
        id: `group-act-${l.id}`,
        created_at: l.created_at,
        category: "team",
        action: l.action || "UPDATE",
        actor_id: l.actor_id,
        actor_name: l.actor_name,
        actor_email: l.actor_email,
        description: l.description,
        entity_name: group.name,
        entity_type: "team",
      });
    });

    // 3. Team Shared Documents (include historical/deleted for complete activity audit)
    const [teamSharedDocs] = await db.query(
      `SELECT sd.id as share_id,
              sd.document_id,
              sd.version_id,
              sd.shared_at,
              sd.role,
              sd.shared_by AS actor_id,
              d.filename,
              COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) AS actor_name,
              u.email AS actor_email
       FROM shared_documents sd
       JOIN documents d ON sd.document_id = d.id
       LEFT JOIN userstable u ON sd.shared_by = u.id
       WHERE sd.group_id = ?`,
      [groupId]
    );

    const teamDocIds = [...new Set(teamSharedDocs.map((d) => d.document_id))];
    const docSharedAtMap = new Map();
    const folderSharedAtMap = new Map();

    teamSharedDocs.forEach((sd) => {
      const shareTime = new Date(sd.shared_at);
      if (!docSharedAtMap.has(sd.document_id) || shareTime < docSharedAtMap.get(sd.document_id)) {
        docSharedAtMap.set(sd.document_id, shareTime);
      }
      allLogs.push({
        id: `share-doc-${sd.share_id}`,
        created_at: sd.shared_at,
        category: "shares",
        action: "SHARE",
        actor_id: sd.actor_id,
        actor_name: sd.actor_name || "User",
        actor_email: sd.actor_email || "",
        description: `${sd.actor_name || "User"} shared document "${sd.filename}" with team "${group.name}" (${sd.role || "Viewer"} access)`,
        entity_name: sd.filename,
        entity_type: "document",
      });
    });

    // 4. Team Shared Folders & Nested Folders/Files (include historical/deleted for complete audit)
    const [teamSharedFolders] = await db.query(
      `SELECT sf.id as share_id,
              sf.folder_id,
              sf.shared_at,
              sf.role,
              sf.shared_by AS actor_id,
              f.name as folder_name,
              f.path as folder_path,
              COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) AS actor_name,
              u.email AS actor_email
       FROM shared_folders sf
       JOIN folders f ON sf.folder_id = f.id
       LEFT JOIN userstable u ON sf.shared_by = u.id
       WHERE sf.group_id = ?`,
      [groupId]
    );

    let allTeamFolderIds = [...new Set(teamSharedFolders.map((f) => f.folder_id))];

    teamSharedFolders.forEach((sf) => {
      const shareTime = new Date(sf.shared_at);
      if (!folderSharedAtMap.has(sf.folder_id) || shareTime < folderSharedAtMap.get(sf.folder_id)) {
        folderSharedAtMap.set(sf.folder_id, shareTime);
      }
      allLogs.push({
        id: `share-folder-${sf.share_id}`,
        created_at: sf.shared_at,
        category: "shares",
        action: "SHARE",
        actor_id: sf.actor_id,
        actor_name: sf.actor_name || "User",
        actor_email: sf.actor_email || "",
        description: `${sf.actor_name || "User"} shared folder "${sf.folder_name}" with team "${group.name}" (${sf.role || "Viewer"} access)`,
        entity_name: sf.folder_name,
        entity_type: "folder",
      });
    });

    // Track documents uploaded directly inside team folders
    const folderDocIdSet = new Set();

    // Get child subfolders of team shared folders
    if (allTeamFolderIds.length > 0) {
      let currentFolderIds = [...allTeamFolderIds];
      while (currentFolderIds.length > 0) {
        const [subFolders] = await db.query(
          "SELECT id, parent_id FROM folders WHERE parent_id IN (?)",
          [currentFolderIds]
        );
        if (subFolders.length === 0) break;
        const newIds = [];
        subFolders.forEach((sf) => {
          const parentShareTime = folderSharedAtMap.get(sf.parent_id) || teamMinTime;
          if (!folderSharedAtMap.has(sf.id)) {
            folderSharedAtMap.set(sf.id, parentShareTime);
          }
          if (!allTeamFolderIds.includes(sf.id)) {
            newIds.push(sf.id);
            allTeamFolderIds.push(sf.id);
          }
        });
        if (newIds.length === 0) break;
        currentFolderIds = newIds;
      }

      // Get documents inside team shared folders
      const [folderDocs] = await db.query(
        "SELECT id, filename, folder_id FROM documents WHERE folder_id IN (?)",
        [allTeamFolderIds]
      );
      folderDocs.forEach((fd) => {
        folderDocIdSet.add(fd.id);
        const folderShareTime = folderSharedAtMap.get(fd.folder_id) || teamMinTime;
        if (!docSharedAtMap.has(fd.id)) {
          docSharedAtMap.set(fd.id, folderShareTime);
        }
        if (!teamDocIds.includes(fd.id)) {
          teamDocIds.push(fd.id);
        }
      });
    }

    // Helper to format raw descriptions
    const cleanLogDescription = (desc = "") => {
      if (!desc) return "";
      // Handle (+X / -Y) raw format
      const match = desc.match(/\(\s*\+(\d+)\s*\/\s*-(\d+)\s*\)/);
      if (match) {
        const added = parseInt(match[1], 10);
        const removed = parseInt(match[2], 10);
        const prefix = desc.replace(/\(\s*\+(\d+)\s*\/\s*-(\d+)\s*\)/, "").trim();
        if (added > 0 && removed === 0) {
          return `${prefix} (Added ${added} member${added > 1 ? "s" : ""})`;
        } else if (removed > 0 && added === 0) {
          return `${prefix} (Removed ${removed} member${removed > 1 ? "s" : ""})`;
        } else if (added > 0 && removed > 0) {
          return `${prefix} (${added} added, ${removed} removed)`;
        }
        return prefix;
      }
      return desc;
    };

    // Clean initial team logs & assign accurate action types for historical logs
    allLogs.forEach((l) => {
      const match = (l.description || "").match(/\(\s*\+(\d+)\s*\/\s*-(\d+)\s*\)/);
      if (match) {
        const added = parseInt(match[1], 10);
        const removed = parseInt(match[2], 10);
        if (removed > 0 && added === 0) {
          l.action = "MEMBER_REMOVE";
        } else if (added > 0 && removed === 0) {
          l.action = "MEMBER_ADD";
        } else if (added > 0 && removed > 0) {
          l.action = "MEMBER_UPDATE";
        }
      }
      l.description = cleanLogDescription(l.description);
    });

    // 5. Activity Logs strictly on Team Documents & Folders (Views, Downloads, Edits, Deletes, Shares, Outsider shares)
    const assetConditions = [];
    const assetParams = [];

    if (teamDocIds.length > 0) {
      assetConditions.push("(LOWER(al.entity_type) IN ('document', 'file', 'version') AND al.entity_id IN (?))");
      assetParams.push(teamDocIds);
    }
    if (allTeamFolderIds.length > 0) {
      assetConditions.push("(LOWER(al.entity_type) = 'folder' AND al.entity_id IN (?))");
      assetParams.push(allTeamFolderIds);
    }

    // Include outsider shares and activities tagged with this team
    assetConditions.push("(al.new_value LIKE ? OR al.new_value LIKE ?)");
    assetParams.push(`%"groupId":${groupId}%`, `%"groupId":"${groupId}"%`);

    if (assetConditions.length > 0) {
      const [docActLogs] = await db.query(
        `SELECT al.id,
                al.created_at,
                al.module,
                al.action,
                al.entity_type,
                al.entity_id,
                al.description,
                al.user_id AS actor_id,
                COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) AS actor_name,
                u.email AS actor_email,
                d.filename AS doc_filename,
                f.name AS folder_name
         FROM activity_logs al
         LEFT JOIN userstable u ON al.user_id = u.id
         LEFT JOIN documents d ON (LOWER(al.entity_type) IN ('document', 'file', 'version') AND al.entity_id = d.id)
         LEFT JOIN folders f ON (LOWER(al.entity_type) = 'folder' AND al.entity_id = f.id)
         WHERE (${assetConditions.join(" OR ")})
           AND al.created_at >= ?
           AND (al.module NOT IN ('AUTH', 'LOGIN', 'LOGOUT', 'USER', 'ROLE', 'SYSTEM'))
           AND (al.action NOT IN ('LOGIN', 'LOGOUT', 'ROLE_CHANGE', 'PASSWORD_RESET'))
         ORDER BY al.created_at DESC`,
        [...assetParams, teamMinTime]
      );

      docActLogs.forEach((l) => {
        const logTime = new Date(l.created_at).getTime();

        // Exclude activities that occurred before the document/folder was shared with this team
        if (l.entity_type === "folder") {
          const folderShareTime = folderSharedAtMap.get(l.entity_id);
          if (folderShareTime && logTime < folderShareTime.getTime() - 10000) {
            return;
          }
        } else if (l.entity_id && (l.entity_type === "document" || l.entity_type === "file" || l.entity_type === "version")) {
          const docShareTime = docSharedAtMap.get(l.entity_id);
          if (docShareTime && logTime < docShareTime.getTime() - 10000) {
            return;
          }
        }

        const act = (l.action || "").toUpperCase();
        const desc = (l.description || "").toLowerCase();
        const entityName = l.doc_filename || l.folder_name || (l.entity_type === "folder" ? "Folder" : "Document");

        const isView = act === "VIEW" || desc.includes("viewed") || desc.includes("opened");
        const isDownload = act === "DOWNLOAD" || desc.includes("downloaded");
        const isShare = act === "SHARE" || desc.includes("shared");
        const isDelete = act === "DELETE" || desc.includes("deleted") || desc.includes("delete") || desc.includes("recycle") || desc.includes("trash");
        const isUpload = act === "UPLOAD" || (act === "CREATE" && l.module === "DOCUMENT");

        // If it's a file upload, only allow it if uploaded inside a team shared folder on or after folder share time
        if (isUpload && (!folderDocIdSet.has(l.entity_id) || logTime < teamMinTime.getTime())) {
          return;
        }

        let category = "files";
        let actionName = l.action || "UPDATE";

        if (isShare) {
          category = "shares";
          actionName = "SHARE";
        } else if (isView) {
          category = "views";
          actionName = "VIEW";
        } else if (isDelete) {
          category = "delete";
          actionName = "DELETE";
        } else if (isDownload) {
          category = "downloads";
          actionName = "DOWNLOAD";
        } else if (isUpload) {
          category = "files";
          actionName = "UPLOAD";
        }

        allLogs.push({
          id: `doc-act-${l.id}`,
          created_at: l.created_at,
          category,
          action: actionName,
          actor_id: l.actor_id,
          actor_name: l.actor_name || "User",
          actor_email: l.actor_email || "",
          description: cleanLogDescription(l.description),
          entity_name: entityName,
          entity_type: l.entity_type,
        });
      });
    }

    // 6. View / Open Logs on Team Documents
    if (teamDocIds.length > 0) {
      const [openLogs] = await db.query(
        `SELECT sol.id,
                sol.opened_at as created_at,
                sol.document_id,
                sol.opened_by AS actor_id,
                d.filename as doc_name,
                COALESCE(CONCAT(u.firstname, ' ', u.lastname), u.email) AS actor_name,
                u.email AS actor_email
         FROM shared_document_open_logs sol
         LEFT JOIN userstable u ON sol.opened_by = u.id
         JOIN documents d ON sol.document_id = d.id
         WHERE sol.document_id IN (?)
           AND sol.opened_at >= ?
         ORDER BY sol.opened_at DESC LIMIT 100`,
        [teamDocIds, teamMinTime]
      );

      openLogs.forEach((ol) => {
        const logTime = new Date(ol.created_at).getTime();
        const docShareTime = docSharedAtMap.get(ol.document_id);
        if (docShareTime && logTime < docShareTime.getTime() - 10000) {
          return; // Skip opens that occurred before document was shared with the team
        }

        const alreadyExists = allLogs.some((existing) => {
          if (existing.category !== "views") return false;
          const sameActor =
            (existing.actor_id && ol.actor_id && String(existing.actor_id) === String(ol.actor_id)) ||
            (existing.actor_email && ol.actor_email && existing.actor_email.toLowerCase() === ol.actor_email.toLowerCase());
          if (!sameActor) return false;
          const diff = Math.abs(new Date(existing.created_at).getTime() - logTime);
          return diff < 120000; // within 2 minutes
        });

        if (!alreadyExists) {
          allLogs.push({
            id: `open-log-${ol.id}`,
            created_at: ol.created_at,
            category: "views",
            action: "VIEW",
            actor_id: ol.actor_id,
            actor_name: ol.actor_name || "User",
            actor_email: ol.actor_email || "",
            description: `${ol.actor_name || "User"} viewed document "${ol.doc_name}"`,
            entity_name: ol.doc_name,
            entity_type: "document",
          });
        }
      });
    }

    // 7. Sort all logs descending by created_at
    allLogs.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    // Deduplicate any logs that have identical timestamp bucket, actor, action, and entity
    const seenMap = new Set();
    const uniqueLogs = allLogs.filter((item) => {
      const timeKey = Math.floor(new Date(item.created_at).getTime() / 60000); // 1 minute bucket
      const actorKey = item.actor_id || (item.actor_email ? item.actor_email.toLowerCase() : "") || item.actor_name || "unknown";
      const key = `${timeKey}-${actorKey}-${item.action}-${item.entity_name}`;
      if (seenMap.has(key)) return false;
      seenMap.add(key);
      return true;
    });

    res.json({
      group: {
        id: group.id,
        name: group.name,
        created_by: group.created_by,
      },
      totalLogs: uniqueLogs.length,
      logs: uniqueLogs,
    });
  } catch (err) {
    console.error("Error fetching group activity logs:", err);
    res.status(500).json({ message: "Server error fetching team activity logs." });
  }
};
