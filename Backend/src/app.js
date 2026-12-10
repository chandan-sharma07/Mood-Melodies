const express = require("express");
const cookieParser = require("cookie-parser");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const { isOriginAllowed, corsOptions } = require("./config/cors");

const app = express();

app.set("trust proxy", 1);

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

// Rate Limiters
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many requests, please try again later." },
});

const restLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many requests, please try again later." },
});

// Routes
const authRoutes = require("./routes/auth.routes");
const songRoutes = require("./routes/song.routes");
const eventRoutes = require("./routes/event.routes");
const analyticsRoutes = require("./routes/analytics.routes");

app.use("/api/auth", authLimiter, authRoutes);
app.use(restLimiter);
app.use("/api/songs", songRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/analytics", analyticsRoutes);

module.exports = app;
