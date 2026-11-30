const express = require("express");
const router = express.Router();
const { sendEmailAlert } = require("../controllers/emailController");

router.post("/", sendEmailAlert);

module.exports = router;
