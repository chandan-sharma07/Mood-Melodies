const express = require("express");
const router = express.Router();
const jamendoController = require("../controllers/jamendo.controller");
const authMiddleware = require("../middlewares/auth.middlewares");

router.get("/stream", authMiddleware, jamendoController.streamSongs); // <-- Jamendo streaming API

module.exports = router;

