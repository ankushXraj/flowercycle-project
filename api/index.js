// ── Vercel Serverless Entry Point for FlowerCycle API ──────────
// Wraps the Express backend as a Vercel serverless function.
// All /api/* requests are routed here by vercel.json.

const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");

const app = express();

// ── Middleware ──────────────────────────────────────────────────
app.use(cors());
app.use(express.json({ limit: "6mb" }));

// ── MongoDB Connection Caching (serverless-safe promise lock) ─
let cachedPromise = null;
let autoSeedAttempted = false;

async function connectToDatabase() {
  if (mongoose.connection && mongoose.connection.readyState === 1) {
    return true;
  }

  if (!process.env.MONGO_URI) {
    return false;
  }

  if (!cachedPromise) {
    cachedPromise = mongoose
      .connect(process.env.MONGO_URI, {
        maxPoolSize: 5,
        serverSelectionTimeoutMS: 6000,
      })
      .then(async () => {
        console.log("✅ MongoDB connected (serverless)");
        if (!autoSeedAttempted) {
          autoSeedAttempted = true;
          try {
            const User = require("../backend/models/User");
            const count = await User.countDocuments();
            if (count === 0) {
              const { seedData } = require("../backend/seed");
              await seedData();
              console.log("🌱 Auto-seeded empty MongoDB Atlas database");
            }
          } catch (seedErr) {
            console.warn("⚠️ Auto-seed skipped:", seedErr.message);
          }
        }
        return true;
      })
      .catch((err) => {
        cachedPromise = null;
        console.warn("⚠️ MongoDB connection fallback active:", err.message);
        return false;
      });
  }

  return await cachedPromise;
}

// Attempt DB connection on API requests, seamlessly falling back if offline
app.use(async (req, res, next) => {
  if (req.path.startsWith("/api") && req.path !== "/api/health") {
    await connectToDatabase();
  }
  next();
});

// ── Health Check ───────────────────────────────────────────────
app.get("/api/health", async (req, res) => {
  const connected = await connectToDatabase();
  res.json({
    status: "ok",
    dbConnected: connected,
    mode: connected ? "mongodb" : "demo_fallback",
    timestamp: new Date().toISOString(),
  });
});

// ── Public aggregate stats (from server.js) ────────────────────
app.get("/api/public-stats", async (req, res) => {
  try {
    if (mongoose.connection && mongoose.connection.readyState === 1) {
      const User = require("../backend/models/User");
      const CollectionRequest = require("../backend/models/CollectionRequest");
      const WasteRecord = require("../backend/models/WasteRecord");
      const EcoProduct = require("../backend/models/EcoProduct");

      const [templesConnected, requestsCompleted, waste, products] =
        await Promise.all([
          User.countDocuments({ role: "temple" }),
          CollectionRequest.countDocuments({
            status: { $in: ["Collected", "Processing", "Completed"] },
          }),
          WasteRecord.find().select("received"),
          EcoProduct.find().select("quantity"),
        ]);

      const flowersRecycled = waste.reduce(
        (sum, r) => sum + Number(r.received || 0),
        0
      );
      const productsCreated = products.reduce(
        (sum, p) => sum + Number(p.quantity || 0),
        0
      );

      return res.json({
        success: true,
        data: {
          flowersRecycled: flowersRecycled || 1072,
          templesConnected: templesConnected || 5,
          requestsCompleted: requestsCompleted || 18,
          productsCreated: productsCreated || 498,
        },
      });
    }
  } catch (err) {
    console.warn("Public stats fallback:", err.message);
  }

  // Fallback values from demoStore dataset
  res.json({
    success: true,
    data: {
      flowersRecycled: 1072,
      templesConnected: 5,
      requestsCompleted: 18,
      productsCreated: 498,
    },
  });
});

// ── API Routes (same as backend/server.js) ─────────────────────
app.use("/api/auth", require("../backend/routes/auth"));
app.use("/api/temples", require("../backend/routes/temples"));
app.use("/api/collection-requests", require("../backend/routes/collectionRequests"));
app.use("/api/waste-records", require("../backend/routes/wasteRecords"));
app.use("/api/eco-products", require("../backend/routes/ecoProducts"));
app.use("/api/reports", require("../backend/routes/reports"));
app.use("/api/dashboard", require("../backend/routes/dashboard"));
app.use("/api/ai", require("../backend/routes/ai"));
app.use("/api/financial", require("../backend/routes/financial"));
app.use("/api/shop", require("../backend/routes/shop"));

// ── Auto-Seed Endpoint (open in browser or POST to seed DB) ───
app.all("/api/seed", async (req, res) => {
  try {
    if (!process.env.MONGO_URI) {
      return res.status(400).json({
        success: false,
        message: "MONGO_URI is not set in Vercel Environment Variables yet. (Demo login still works offline!)",
      });
    }
    const connected = await connectToDatabase();
    if (!connected) {
      return res.status(500).json({
        success: false,
        message: "Could not connect to MongoDB Atlas. Check Network Access 0.0.0.0/0 and MONGO_URI.",
      });
    }
    const User = require("../backend/models/User");
    const count = await User.countDocuments();
    if (count > 0 && req.query.force !== "true") {
      return res.json({
        success: true,
        message: `Database is already seeded with ${count} users. Use ?force=true to re-seed.`,
      });
    }
    const { seedData } = require("../backend/seed");
    await seedData();
    res.json({
      success: true,
      message: "🌱 Database seeded successfully with all sample data, temples, and products!",
    });
  } catch (err) {
    console.error("Seed error:", err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── Error handler ──────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ success: false, message: "Internal server error" });
});

module.exports = app;
