const jwt = require("jsonwebtoken");
const User = require("../models/User");
const { isDbConnected, getJwtSecret, findDemoUserById, sanitizeUser } = require("../services/demoStore");

// Verify JWT token
const protect = async (req, res, next) => {
  try {
    let token;

    if (
      req.headers.authorization &&
      req.headers.authorization.startsWith("Bearer")
    ) {
      token = req.headers.authorization.split(" ")[1];
    }

    if (!token) {
      return res
        .status(401)
        .json({ success: false, message: "Not authorized, no token" });
    }

    const decoded = jwt.verify(token, getJwtSecret());

    if (isDbConnected()) {
      req.user = await User.findById(decoded.id).select("-password");
    } else {
      const demo = findDemoUserById(decoded.id);
      req.user = demo ? sanitizeUser(demo) : null;
    }

    if (!req.user) {
      return res
        .status(401)
        .json({ success: false, message: "User not found" });
    }

    next();
  } catch (error) {
    res.status(401).json({ success: false, message: "Not authorized, token failed" });
  }
};

// Role-based access
const authorize = (...roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Role '${req.user.role}' is not authorized to access this route`,
      });
    }
    next();
  };
};

module.exports = { protect, authorize };
