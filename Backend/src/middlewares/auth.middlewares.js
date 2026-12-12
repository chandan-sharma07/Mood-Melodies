const blacklistModel = require("../models/blacklist.model");
const redisClient = require("../config/cache");
const jwt = require("jsonwebtoken");
const logger = require("../utils/logger");

function createAuthMiddleware({
  blacklist = blacklistModel,
  cache = redisClient,
  jwtLib = jwt,
} = {}) {
  return async (req, res, next) => {
    try {
      const token = req.cookies?.token;
      if (typeof token !== "string" || token.length === 0) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const decoded = jwtLib.verify(token, process.env.JWT_SECRET, {
        algorithms: ["HS256"],
      });

      if (decoded && typeof decoded.jti === "string" && decoded.jti.length > 0) {
        const redisKey = `bl:${decoded.jti}`;
        const isBlacklistedInRedis = await cache.get(redisKey);
        if (isBlacklistedInRedis === "blacklisted") {
          return res.status(401).json({ message: "Unauthorized" });
        }

        const isBlacklistedInDB = await blacklist.findOne({ jti: decoded.jti });
        if (isBlacklistedInDB) {
          return res.status(401).json({ message: "Unauthorized" });
        }
      }

      req.user = decoded;
      return next();
    } catch (error) {
      if (
        error.name === "JsonWebTokenError" ||
        error.name === "TokenExpiredError" ||
        error.name === "NotBeforeError"
      ) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      logger.error("Auth middleware error", { requestId: req.id, error });
      return res.status(500).json({ message: "Error authenticating user" });
    }
  };
}

const authMiddleware = createAuthMiddleware();
authMiddleware.createAuthMiddleware = createAuthMiddleware;

module.exports = authMiddleware;
