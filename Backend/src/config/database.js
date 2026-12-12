const mongoose = require("mongoose");
const dns = require("dns");
const logger = require("../utils/logger");

const connectDB = async () => {
    try {
        if (process.env.USE_GOOGLE_DNS === "true") {
            // Optional workaround for networks whose local DNS blocks MongoDB SRV lookups
            dns.setServers(["8.8.8.8", "8.8.4.4"]);
        }

        await mongoose.connect(process.env.MONGO_URI);
        logger.info("MongoDB connected");
    } catch (error) {
        logger.error("Error connecting to MongoDB", { error });
        process.exit(1);
    }
};

module.exports = connectDB;