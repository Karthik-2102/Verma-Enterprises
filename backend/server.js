const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const compression = require("compression");

require("dotenv").config();

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");

/* Baseline HTTP Security Headers */
app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    res.setHeader("X-XSS-Protection", "0");
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    next();
});

/* Performance Middleware */
app.use(compression());

/* Route Modules */
const otpRoutes     = require("./routes/otpRoutes");
const authRoutes    = require("./routes/authRoutes");
const serviceRoutes = require("./routes/serviceRoutes");
const orderRoutes   = require("./routes/ordersRoutes");
const cardRoutes         = require("./routes/cardRoutes");
const jobRoutes          = require("./routes/jobRoutes");
const notificationRoutes = require("./routes/notificationRoutes");

/* Queue Initializer */
const { initQueueHandlers } = require("./utils/registerQueueHandlers");
initQueueHandlers();

/* Upload & Security Middleware */
const { handleUploadError } = require("./middleware/uploadMiddleware");
const { blockScannerAndBots, createRateLimiter } = require("./middleware/securityGuard");

/* Strict CORS Allowlist */
const envOrigins = (process.env.CORS_ORIGINS || "")
    .split(",")
    .map(s => s.trim())
    .filter(Boolean);

const corsOptions = {
    origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (
            origin === "https://vermaenterprises.vercel.app" ||
            /^https:\/\/vermaenterprises[a-z0-9-]*\.vercel\.app$/i.test(origin) ||
            /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin) ||
            envOrigins.includes(origin)
        ) {
            return callback(null, true);
        }
        return callback(new Error("Origin not allowed by CORS"));
    },
    credentials: true
};

/* Middleware */
app.use(cors(corsOptions));
app.use(express.json({ limit: "2mb" }));
app.use(blockScannerAndBots);

const apiRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 220,
    keyPrefix: "api",
    message: "Too many requests from this IP. Please slow down."
});
const authRateLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 20,
    keyPrefix: "auth",
    message: "Too many authentication attempts from this IP. Please try again in 10 minutes."
});
app.use("/api", apiRateLimiter);

/* Load core queue/job model */
require("./models/Job");

/* Route Registration */
app.get("/api/health", (req, res) => {
    res.json({ ok: true, service: "verma-enterprises-api" });
});
app.use("/api/otp", authRateLimiter, otpRoutes);
app.use("/api/auth", authRateLimiter, authRoutes);
app.use("/api/services", serviceRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/cards", cardRoutes);
app.use("/api/jobs", jobRoutes);
app.use("/api/notifications", notificationRoutes);

/* Upload Error Handling — must be after all routes */
app.use(handleUploadError);

/* Database Connection */
mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log("MongoDB Connected"))
    .catch(err => console.error("MongoDB Connection Error:", err?.message || err));

/* Port */
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
