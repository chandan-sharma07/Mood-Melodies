const express = require("express");
const cookieParser = require("cookie-parser");
const cors = require("cors");
const helmet = require("helmet");
const { isOriginAllowed, corsOptions } = require("./config/cors");
const { restLimiter } = require("./middlewares/rateLimiters");

const app = express();

app.set("trust proxy", 2);

app.use(helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
}));
app.use(express.json({ limit: "10kb" }));
app.use(express.text({ limit: "10kb", type: ["text/plain"] }));
app.use(cookieParser());

app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && !isOriginAllowed(origin)) {
        return res.status(403).json({ message: "Origin not allowed" });
    }
    return next();
});

app.use(cors(corsOptions));

// General API rate limiter (300 requests / 15 min)
app.use(restLimiter);

// Routes
const authRoutes = require("./routes/auth.routes");
const songRoutes = require("./routes/song.routes");
const eventRoutes = require("./routes/event.routes");
const analyticsRoutes = require("./routes/analytics.routes");

app.use("/api/auth", authRoutes);
app.use("/api/songs", songRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/analytics", analyticsRoutes);

module.exports = app;
