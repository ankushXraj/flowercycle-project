const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const FinancialConfig = require("../models/FinancialConfig");
const { calculateWasteToWealth } = require("./financialEngine");

const DEFAULT_JWT_SECRET = "flowercycle_jwt_secret_key_2026";

function getJwtSecret() {
  return process.env.JWT_SECRET || DEFAULT_JWT_SECRET;
}

function isDbConnected() {
  return Boolean(mongoose.connection && mongoose.connection.readyState === 1);
}

// ── Seeded Demo Users (exact match with backend/seed.js) ──────────
const demoUsers = [
  {
    _id: "demo_user_admin",
    id: "demo_user_admin",
    name: "Admin",
    email: "admin@flowercycle.com",
    password: "admin123",
    role: "admin",
    phone: "9876543210",
  },
  {
    _id: "demo_user_shiv",
    id: "demo_user_shiv",
    name: "Shiv Temple",
    email: "shiv@temple.com",
    password: "temple123",
    role: "temple",
    phone: "9876543211",
    address: "Main Road, Varanasi, UP 221001",
    contactPerson: "Pandit Ramesh",
    templeName: "Shiv Temple",
  },
  {
    _id: "demo_user_hanuman",
    id: "demo_user_hanuman",
    name: "Hanuman Temple",
    email: "hanuman@temple.com",
    password: "temple123",
    role: "temple",
    phone: "9876543212",
    address: "Gandhi Nagar, Lucknow, UP 226001",
    contactPerson: "Mahant Suresh",
    templeName: "Hanuman Temple",
  },
  {
    _id: "demo_user_durga",
    id: "demo_user_durga",
    name: "Durga Temple",
    email: "durga@temple.com",
    password: "temple123",
    role: "temple",
    phone: "9876543213",
    address: "Temple Street, Prayagraj, UP 211001",
    contactPerson: "Pujari Dinesh",
    templeName: "Durga Temple",
  },
  {
    _id: "demo_user_kashi",
    id: "demo_user_kashi",
    name: "Kashi Vishwanath Trust",
    email: "kashi@temple.com",
    password: "temple123",
    role: "temple",
    phone: "9876543216",
    address: "Dashashwamedh Ghat, Varanasi, UP 221001",
    contactPerson: "Acharya Mohan",
    templeName: "Kashi Vishwanath Trust",
  },
  {
    _id: "demo_user_iskcon",
    id: "demo_user_iskcon",
    name: "ISKCON Noida Center",
    email: "iskcon@temple.com",
    password: "temple123",
    role: "temple",
    phone: "9876543217",
    address: "Sector 33, Noida, UP 201301",
    contactPerson: "Das Govind",
    templeName: "ISKCON Noida Center",
  },
  {
    _id: "demo_user_team",
    id: "demo_user_team",
    name: "Collection Team",
    email: "team@flowercycle.com",
    password: "team123",
    role: "collection",
    phone: "9876543214",
  },
  {
    _id: "demo_user_processing",
    id: "demo_user_processing",
    name: "Processing Unit",
    email: "processing@flowercycle.com",
    password: "processing123",
    role: "processing",
    phone: "9876543215",
  },
  {
    _id: "demo_user_customer",
    id: "demo_user_customer",
    name: "Aarav Sharma",
    email: "customer@flowercycle.com",
    password: "customer123",
    role: "customer",
    phone: "9876543299",
    address: "B-42, Sector 62, Noida, UP 201309",
  },
];

const templeUserMap = {
  "Shiv Temple": "demo_user_shiv",
  "Hanuman Temple": "demo_user_hanuman",
  "Durga Temple": "demo_user_durga",
  "Kashi Vishwanath Trust": "demo_user_kashi",
  "ISKCON Noida Center": "demo_user_iskcon",
};

let initialized = false;
let demoRequests = [];
let demoWaste = [];
let demoProducts = [];
let demoTransactions = [];
let demoOrders = [];
let demoCarts = {};
let demoConfig = null;

function ensureInitialized() {
  if (initialized) return;
  initialized = true;

  demoConfig = new FinancialConfig({ configKey: "default" });

  try {
    const jsonPath = path.join(__dirname, "..", "..", "dataset", "flowercycle-dataset.json");
    if (fs.existsSync(jsonPath)) {
      const parsed = JSON.parse(fs.readFileSync(jsonPath, "utf-8"));

      demoRequests = (parsed.collectionRequests || []).map((r, idx) => {
        const est =
          r.financialEstimate ||
          calculateWasteToWealth(
            {
              flower: r.flower,
              quantity: r.quantity,
              condition: r.condition || "Fresh",
              contaminationPct: r.contaminationPct ?? 5,
              preferredMethod: r.preferredMethod || "auto_best",
            },
            demoConfig
          );

        return {
          _id: r._id || `demo_req_${idx + 1}`,
          requestId: r.requestId || `FC100000${String(idx + 1).padStart(2, "0")}`,
          templeUser: r.templeUser || templeUserMap[r.temple] || "demo_user_kashi",
          condition: r.condition || "Fresh",
          contaminationPct: r.contaminationPct ?? 5,
          preferredMethod: r.preferredMethod || "auto_best",
          ...r,
          financialEstimate: est,
        };
      });

      demoWaste = (parsed.wasteRecords || []).map((w, idx) => ({
        _id: w._id || `demo_waste_${idx + 1}`,
        recordId: w.recordId || `WR100000${String(idx + 1).padStart(2, "0")}`,
        ...w,
      }));

      demoProducts = (parsed.ecoProducts || []).map((p, idx) => ({
        _id: p._id || `demo_prod_${idx + 1}`,
        productId: p.productId || `EP100000${String(idx + 1).padStart(2, "0")}`,
        ...p,
      }));

      demoTransactions = demoRequests.map((r, idx) => {
        const sel = r.financialEstimate.selected || {};
        const isPaid = r.status === "Completed" && idx % 2 === 0;
        return {
          _id: `demo_tx_${idx + 1}`,
          requestId: r.requestId,
          templeUser: r.templeUser,
          templeName: r.temple,
          type: isPaid ? "temple_payment" : "waste_estimate",
          status: isPaid ? "Paid" : "Estimated",
          flowerType: r.financialEstimate.inputSummary?.flowerType || r.flower,
          wasteQuantityKg: r.quantity,
          usableWasteKg: r.financialEstimate.massBalance?.usableWasteKg || r.quantity,
          productKey: sel.productKey,
          productName: sel.productName,
          estimatedOutputKg: sel.estimatedOutputKg,
          estimatedRevenueINR: sel.totalRevenueINR,
          directProductionCostINR: sel.directProductionCostINR,
          operatingExpensesINR: sel.operatingOverheadINR,
          totalExpensesINR: sel.totalExpensesINR,
          grossProfitINR: sel.grossProfitINR,
          netProfitINR: sel.netProfitINR,
          templeRewardINR: sel.templeRewardINR,
          flowercycleProfitINR: sel.flowercycleProfitINR,
          date: r.date,
          notes: `Estimated economics for ${r.requestId}`,
        };
      });
      demoOrders = [
        {
          _id: "demo_ord_1",
          orderId: "ORD26110001",
          user: "demo_user_customer",
          customerName: "Aarav Sharma",
          phone: "9876543299",
          deliveryAddress: "B-42, Sector 62, Noida, UP 201309",
          items: [
            {
              product: "SH1001",
              productId: "SH1001",
              name: "Sacred Sandalwood Flower Agarbatti",
              category: "Natural Incense Sticks",
              variant: "Sandalwood",
              packSize: "100g (50 Sticks)",
              unitPrice: 95,
              quantity: 2,
              lineTotal: 190,
              image: "assets/products/incense-sandalwood.jpg",
            },
          ],
          subtotalINR: 190,
          deliveryChargeINR: 49,
          totalAmountINR: 239,
          paymentMethod: "Cash on Delivery (COD)",
          paymentStatus: "COD Pending",
          orderStatus: "Delivered",
          createdAt: "2026-11-26T10:00:00.000Z",
        },
      ];
    }
  } catch (err) {
    console.warn("demoStore dataset load notice:", err.message);
  }
}

function sanitizeUser(u) {
  if (!u) return null;
  const { password, ...rest } = u;
  return { ...rest, id: u._id };
}

function findDemoUserByEmail(email) {
  ensureInitialized();
  const normalized = String(email || "").trim().toLowerCase();
  return demoUsers.find((u) => u.email.toLowerCase() === normalized) || null;
}

function findDemoUserById(id) {
  ensureInitialized();
  return demoUsers.find((u) => String(u._id) === String(id)) || null;
}

function createDemoUser(data) {
  ensureInitialized();
  const id = `demo_user_${Date.now()}`;
  const newUser = {
    _id: id,
    id,
    name: data.name,
    email: String(data.email || "").toLowerCase(),
    password: data.password,
    role: data.role || "temple",
    phone: data.phone || "",
    address: data.address || "",
    contactPerson: data.contactPerson || "",
    templeName: data.templeName || data.name,
  };
  demoUsers.push(newUser);
  return newUser;
}

function signDemoToken(user) {
  return jwt.sign({ id: user._id, role: user.role }, getJwtSecret(), {
    expiresIn: process.env.JWT_EXPIRES_IN || "7d",
  });
}

module.exports = {
  isDbConnected,
  getJwtSecret,
  sanitizeUser,
  findDemoUserByEmail,
  findDemoUserById,
  createDemoUser,
  signDemoToken,
  getUsers: () => {
    ensureInitialized();
    return demoUsers;
  },
  getRequests: () => {
    ensureInitialized();
    return demoRequests;
  },
  getWaste: () => {
    ensureInitialized();
    return demoWaste;
  },
  getProducts: () => {
    ensureInitialized();
    return demoProducts;
  },
  getTransactions: () => {
    ensureInitialized();
    return demoTransactions;
  },
  getOrders: () => {
    ensureInitialized();
    return demoOrders;
  },
  getCartForUser: (userId) => {
    ensureInitialized();
    return demoCarts[userId] || [];
  },
  setCartForUser: (userId, items) => {
    ensureInitialized();
    demoCarts[userId] = items;
    return demoCarts[userId];
  },
  getConfig: () => {
    ensureInitialized();
    return demoConfig;
  },
};
