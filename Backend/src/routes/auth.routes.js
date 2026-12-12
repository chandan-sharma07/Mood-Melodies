const { Router } = require("express");
const router = Router();

const { registerUser, loginUser, logoutUser, getMe, deleteMe, getRecommendedArtists } = require("../controllers/auth.controllers");
const authMiddleware = require("../middlewares/auth.middlewares");
const { loginLimiter, deleteAccountLimiter, registerLimiter } = require("../middlewares/rateLimiters");


// Routes
router.post("/register", registerLimiter, registerUser);
router.post("/login", loginLimiter, loginUser);
router.post("/logout", logoutUser);
router.get("/get-me", authMiddleware, getMe);
router.delete("/me", authMiddleware, deleteAccountLimiter, deleteMe);
router.get("/recommended-artists", authMiddleware, getRecommendedArtists);

module.exports = router;