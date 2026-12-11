const crypto = require("crypto");
const userModels = require("../models/user.models");
const MoodEvent = require("../models/moodEvent.model");
const PlayEvent = require("../models/playEvent.model");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const blacklistModel = require("../models/blacklist.model");
const redisClient = require("../config/cache");
const { registerSchema, loginSchema } = require("../validators/auth.validators");

const BCRYPT_ROUNDS = 12;
const DUMMY_PASSWORD_HASH =
  "$2b$12$Iu4UCcshPtvmAGMJihCVBOClt1THru/lMOz1R7frVozT/nuwZ5y2y";

const getCookieOptions = (env = process.env) => {
  const isProd = env?.NODE_ENV === "production";
  const rawSameSite = String(env?.COOKIE_SAMESITE || "lax")
    .trim()
    .toLowerCase();
  const allowed = ["lax", "strict", "none"];
  const sameSite = isProd
    ? allowed.includes(rawSameSite)
      ? rawSameSite
      : "lax"
    : "lax";

  return {
    httpOnly: true,
    secure: isProd || sameSite === "none",
    sameSite,
    maxAge: 3 * 24 * 60 * 60 * 1000,
  };
};

const getClearCookieOptions = (env = process.env) => {
  const { httpOnly, secure, sameSite } = getCookieOptions(env);
  return { httpOnly, secure, sameSite };
};

const THREE_DAYS_SECONDS = 3 * 24 * 60 * 60;

const signAuthToken = (userId) =>
  jwt.sign({ id: userId, jti: crypto.randomUUID() }, process.env.JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: "3d",
  });

const getTokenBlacklistTiming = (decoded, nowMs = Date.now()) => {
  if (decoded && typeof decoded.exp === "number") {
    return {
      expiresAt: new Date(decoded.exp * 1000),
      ttlSeconds: Math.max(1, Math.ceil(decoded.exp - nowMs / 1000)),
    };
  }
  return {
    expiresAt: new Date(nowMs + THREE_DAYS_SECONDS * 1000),
    ttlSeconds: THREE_DAYS_SECONDS,
  };
};

const sanitizeUser = (user) => {
  const safeUser = user.toObject ? user.toObject() : { ...user };
  delete safeUser.password;
  return safeUser;
};

const registerUser = async (req, res) => {
  try {
    const parseResult = registerSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        message: parseResult.error.issues[0]?.message || "Invalid input",
      });
    }

    const { username, email, password } = parseResult.data;

    const isAlreadyExist = await userModels.findOne({
      $or: [{ email }, { username }],
    });
    if (isAlreadyExist) {
      return res.status(409).json({ message: "User already exists" });
    }

    const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const user = await userModels.create({
      username,
      email,
      password: hashedPassword,
    });

    const token = signAuthToken(user._id);
    res.cookie("token", token, getCookieOptions());
    res
      .status(200)
      .json({
        message: "User registered successfully",
        user: sanitizeUser(user),
      });
  } catch (error) {
    console.error(error);
    if (error.code === 11000) {
      return res.status(409).json({ message: "User already exists" });
    }
    res.status(500).json({ message: "Error registering user" });
  }
};

const loginUser = async (req, res) => {
  try {
    const parseResult = loginSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        message: parseResult.error.issues[0]?.message || "Invalid input",
      });
    }

    const { email, password } = parseResult.data;

    const user = await userModels.findOne({ email }).select("+password");
    const hashToCompare = user?.password || DUMMY_PASSWORD_HASH;
    const isPasswordValid = await bcrypt.compare(password, hashToCompare);
    if (!user || !isPasswordValid) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const token = signAuthToken(user._id);
    res.cookie("token", token, getCookieOptions());
    res
      .status(200)
      .json({
        message: "User logged in successfully",
        user: sanitizeUser(user),
      });
  } catch (error) {
    console.error("Login Error:", error);
    return res.status(500).json({
      message: "Internal server error",
    });
  }
};

const logoutUser = async (req, res) => {
  try {
    const token = req.cookies?.token;

    if (typeof token !== "string" || token.length === 0) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ["HS256"],
    });

    if (decoded && typeof decoded.jti === "string" && decoded.jti.length > 0) {
      const redisKey = `bl:${decoded.jti}`;
      const isBlacklistedInRedis = await redisClient.get(redisKey);
      if (isBlacklistedInRedis === "blacklisted") {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const isBlacklisted = await blacklistModel.findOne({ jti: decoded.jti });
      if (isBlacklisted) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const { expiresAt, ttlSeconds } = getTokenBlacklistTiming(decoded);
      await blacklistModel.create({ jti: decoded.jti, expiresAt });
      await redisClient.set(redisKey, "blacklisted", "EX", ttlSeconds);
    }

    res.clearCookie("token", getClearCookieOptions());

    return res.status(200).json({
      message: "User logged out successfully",
    });
  } catch (error) {
    if (
      error.name === "JsonWebTokenError" ||
      error.name === "TokenExpiredError" ||
      error.name === "NotBeforeError"
    ) {
      return res.status(401).json({ message: "Unauthorized" });
    }
    if (error.code === 11000) {
      return res.status(401).json({ message: "Unauthorized" });
    }
    console.error(error);
    return res.status(500).json({
      message: "Error logging out user",
    });
  }
};

const getMe = async (req, res) => {
  try {
    const user = await userModels.findById(req.user.id);
    if (!user) {
      return res
        .status(404)
        .json({ success: false, error: "User not found" });
    }

    const [totalSongsPlayed, moodAgg, recentMoods] = await Promise.all([
      PlayEvent.countDocuments({ user: user._id }),
      MoodEvent.aggregate([
        { $match: { user: user._id } },
        { $group: { _id: "$mood", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 1 },
      ]),
      MoodEvent.find({ user: user._id })
        .sort({ createdAt: -1 })
        .limit(10)
        .lean(),
    ]);

    const favoriteMood = moodAgg.length > 0 ? moodAgg[0]._id : "neutral";

    const safeUser = sanitizeUser(user);
    safeUser.totalSongsPlayed = totalSongsPlayed;
    safeUser.favoriteMood = favoriteMood;
    safeUser.moodHistory = recentMoods.map((m) => ({
      mood: m.mood,
      source: m.source,
      timestamp: m.createdAt,
    }));

    res.status(200).json({
      success: true,
      message: "User fetched successfully",
      user: safeUser,
    });
  } catch (error) {
    console.error("getMe error:", error);
    res.status(500).json({ success: false, error: "Error fetching user" });
  }
};

const getRecommendedArtists = async (req, res) => {
  try {
    const artists = [
      "Arijit Singh",
      "KK",
      "Shreya Ghoshal",
      "Atif Aslam",
      "Anuv Jain",
    ];
    res.status(200).json({ success: true, artists });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Error fetching artists" });
  }
};

module.exports = {
  registerUser,
  loginUser,
  logoutUser,
  getMe,
  getRecommendedArtists,
  signAuthToken,
  getTokenBlacklistTiming,
  getCookieOptions,
  getClearCookieOptions,
};
