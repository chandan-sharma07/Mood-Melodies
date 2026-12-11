require("dotenv").config({ quiet: true });
const mongoose = require("mongoose");
const connectDB = require("../src/config/database");
const Blacklist = require("../src/models/blacklist.model");

async function dropOldBlacklist() {
  try {
    await connectDB();
    console.log("Connected to MongoDB.");

    const result = await Blacklist.collection.deleteMany({
      $or: [
        { jti: { $exists: false } },
        { jti: null },
        { token: { $exists: true } },
      ],
    });

    console.log(`Deleted ${result.deletedCount} old blacklist document(s).`);

    await Blacklist.syncIndexes();
    console.log("Blacklist indexes synced.");
  } catch (err) {
    console.error("Failed to drop old blacklist documents:", err);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
    console.log("Disconnected from MongoDB.");
  }
}

if (require.main === module) {
  dropOldBlacklist();
}

module.exports = dropOldBlacklist;
