const express = require('express');
const router = express.Router();
const { getAllRoles, assignRoleWithPermissions , getRolePermissions, updateRolePermissions,updateRoleName,deleteRole } = require('../controllers/roleController')
const { authenticateToken } = require('../middlewares/auth');

// router.post("/role/assign" , authenticateToken , assignRoleToUsers)
router.get("/getRoles" , authenticateToken , getAllRoles)
router.post('/assignRoleWithPermission' , authenticateToken, assignRoleWithPermissions)
router.get("/:roleId/permissions", authenticateToken ,getRolePermissions )
router.put("/:roleId/permissions", authenticateToken ,updateRolePermissions )
router.put("/:roleId/editRole", authenticateToken, updateRoleName);
router.delete("/:roleId/deleteRole", authenticateToken, deleteRole);


module.exports = router
