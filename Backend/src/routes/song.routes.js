const express = require("express");
const router = express.Router();
const jamendoController = require("../controllers/jamendo.controller");

router.get("/stream", jamendoController.streamSongs); // <-- Jamendo streaming API

module.exports = router;

