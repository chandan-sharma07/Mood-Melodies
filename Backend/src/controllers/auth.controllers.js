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

const isProduction = process.env.NODE_ENV === "production";

const cookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: isProduction ? "none" : "lax",
  maxAge: 3 * 24 * 60 * 60 * 1000,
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

    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, {
      expiresIn: "3d",
    });
    res.cookie("token", token, cookieOptions);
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

    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, {
      expiresIn: "3d",
    });
    res.cookie("token", token, cookieOptions);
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
    const token = req.cookies.token;

    if (!token) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    jwt.verify(token, process.env.JWT_SECRET);

    const isBlacklisted = await blacklistModel.findOne({ token });
    if (isBlacklisted) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    await blacklistModel.create({ token });
    await redisClient.set(token, "blacklisted", "EX", 60 * 60 * 24 * 3);

    res.clearCookie("token", cookieOptions);

    return res.status(200).json({
      message: "User logged out successfully",
    });
  } catch (error) {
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
};
