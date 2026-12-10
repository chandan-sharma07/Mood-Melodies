require("dotenv").config({ quiet: true });
const mongoose = require("mongoose");
const connectDB = require("../src/config/database");
const User = require("../src/models/user.models");

function planEmailNormalization(users) {
  const byNormalized = new Map();

  for (const user of users) {
    const rawEmail = typeof user.email === "string" ? user.email : "";
    const normalized = rawEmail.trim().toLowerCase();
    if (!byNormalized.has(normalized)) {
      byNormalized.set(normalized, []);
    }
    byNormalized.get(normalized).push({ ...user, normalized });
  }

  const updates = [];
  const collisions = [];
  let unchanged = 0;

  for (const [normalized, group] of byNormalized.entries()) {
    if (!normalized) {
      collisions.push({ normalized: "(empty)", users: group });
      continue;
    }

    if (group.length > 1) {
      collisions.push({ normalized, users: group });
      continue;
    }

    const [entry] = group;
    if (entry.email === normalized) {
      unchanged++;
    } else {
      updates.push({
        _id: entry._id,
        username: entry.username,
        from: entry.email,
        to: normalized,
      });
    }
  }

  return { updates, collisions, unchanged };
}

async function normalizeEmails({ apply = false } = {}) {
  try {
    await connectDB();
    console.log(`Connected to MongoDB (${apply ? "APPLY" : "DRY-RUN"} mode).`);

    const users = await User.find({}, { _id: 1, username: 1, email: 1 }).lean();
    const { updates, collisions, unchanged } = planEmailNormalization(users);

    console.log(`Scanned ${users.length} users (${unchanged} already normalized).`);

    if (collisions.length > 0) {
      console.log(`Skipping ${collisions.length} email collision group(s):`);
      for (const collision of collisions) {
        const summary = collision.users
          .map((u) => `${u._id} (${u.username || "unknown"}: ${JSON.stringify(u.email)})`)
          .join(", ");
        console.log(`  -> ${collision.normalized}: ${summary}`);
      }
    }

    let appliedCount = 0;
    for (const item of updates) {
      if (apply) {
        await User.updateOne({ _id: item._id }, { $set: { email: item.to } });
        appliedCount++;
        console.log(`Updated ${item._id}: ${JSON.stringify(item.from)} -> ${JSON.stringify(item.to)}`);
      } else {
        console.log(`[dry-run] Would update ${item._id}: ${JSON.stringify(item.from)} -> ${JSON.stringify(item.to)}`);
      }
    }

    if (apply) {
      console.log(`Done. Updated ${appliedCount} user(s); skipped ${collisions.length} collision group(s).`);
    } else {
      console.log(`Dry-run complete. ${updates.length} user(s) would be updated; re-run with --apply to write.`);
    }
  } catch (err) {
    console.error("Email normalization error:", err);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
    console.log("Disconnected from MongoDB.");
  }
}

if (require.main === module) {
  const apply = process.argv.includes("--apply");
  normalizeEmails({ apply });
}

module.exports = {
  planEmailNormalization,
  normalizeEmails,
};
