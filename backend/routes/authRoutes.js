const express = require("express");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");

const router = express.Router();

const User = require("../models/User");
const auth = require("../middleware/authMiddleware");
const jobQueue = require("../utils/jobQueue");
const { buildOtpEmailHtml } = require("../utils/emailTemplates");
const {
    normalizeIdentifier,
    isStrongPassword,
    isAllowedAdminIdentifier,
    maskEmail,
    getLockStatus,
    recordFailedAttempt,
    clearLoginAttempts,
    createSingleUseOtp,
    consumeSingleUseOtp
} = require("../utils/securityHelpers");
const {
    isValidRegistrationName,
    isValidContactIdentifier,
    hasBotHoneypot
} = require("../middleware/securityGuard");

/* REGISTER (Customer accounts only) */
router.post("/register", async (req, res) => {
    try {
        if (hasBotHoneypot(req.body)) {
            return res.status(403).json({ success: false, message: "Blocked automated registration" });
        }

        let { name, identifier, password } = req.body;
        identifier = normalizeIdentifier(identifier);
        name = String(name || "").trim();

        if (!name || !identifier || !password) {
            return res.status(400).json({ success: false, message: "All fields required" });
        }

        if (!isValidRegistrationName(name)) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid full name (letters and spaces only)"
            });
        }

        if (!isValidContactIdentifier(identifier)) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid 10-digit mobile number or email address"
            });
        }

        if (!isStrongPassword(password)) {
            return res.status(400).json({
                success: false,
                message: "Password must be at least 6 characters with uppercase, number, and symbol"
            });
        }

        const existing = await User.findOne({ identifier });
        if (existing) {
            return res.status(409).json({ success: false, message: "Account already exists" });
        }

        const hash = await bcrypt.hash(password, 12);
        await User.create({
            name,
            identifier,
            password: hash,
            role: "user"
        });

        res.json({ success: true, message: "Registered successfully" });
    } catch (err) {
        console.error("Register error:", err?.message || err);
        res.status(500).json({ success: false, message: "Server error" });
    }
});

/* LOGIN — 5 failed attempts = 30-min lockout; Owner/Admin requires 7-digit OTP */
router.post("/login", async (req, res) => {
    try {
        const identifier = normalizeIdentifier(req.body?.identifier);
        const password = String(req.body?.password || "");

        if (!identifier || !password) {
            return res.status(400).json({ success: false, message: "Identifier and password required" });
        }

        const user = await User.findOne({ identifier });
        if (!user) {
            return res.status(401).json({ success: false, message: "Invalid credentials" });
        }

        const lock = getLockStatus(user);
        if (lock.locked) {
            return res.status(423).json({
                success: false,
                locked: true,
                retryAfterMinutes: lock.remainingMinutes,
                message: `Account locked after 5 failed login attempts. Try again in ${lock.remainingMinutes} minute(s).`
            });
        }

        const match = await bcrypt.compare(password.trim(), user.password);
        if (!match) {
            const attempt = await recordFailedAttempt(user);
            if (attempt.lockedNow) {
                return res.status(423).json({
                    success: false,
                    locked: true,
                    retryAfterMinutes: 30,
                    message: "5 failed login attempts reached. Account locked for 30 minutes."
                });
            }
            return res.status(401).json({
                success: false,
                attemptsRemaining: attempt.attemptsLeft,
                message: `Invalid credentials (${attempt.attemptsLeft} attempt${attempt.attemptsLeft === 1 ? "" : "s"} left before 30-min lockout)`
            });
        }

        await clearLoginAttempts(user._id);

        /* Owner / Administrator accounts must complete 7-digit one-use OTP verification (2-min TTL) */
        if (user.role === "admin") {
            if (!isAllowedAdminIdentifier(user.identifier)) {
                return res.status(403).json({
                    success: false,
                    message: "Administrator access restricted"
                });
            }

            const deliveryEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.identifier)
                ? user.identifier
                : normalizeIdentifier((process.env.ADMIN_EMAIL || "").split(",")[0] || process.env.EMAIL_USER);

            if (!deliveryEmail) {
                return res.status(400).json({
                    success: false,
                    message: "Owner email not configured for 2-factor OTP verification"
                });
            }

            const { otp, expiresInSeconds } = await createSingleUseOtp(user.identifier, "admin-login");
            const html = buildOtpEmailHtml({
                purpose: "admin-login",
                otp,
                recipientName: user.name
            });

            await jobQueue.enqueue("send-email", {
                to: deliveryEmail,
                subject: "Owner Login 7-Digit OTP - Verma Enterprises",
                html
            });

            return res.json({
                success: true,
                requiresOtp: true,
                identifier: user.identifier,
                maskedTarget: maskEmail(deliveryEmail),
                expiresInSeconds,
                message: `7-digit owner verification OTP sent to ${maskEmail(deliveryEmail)} (valid 2 mins, one-use only).`
            });
        }

        const token = jwt.sign(
            { id: user._id, role: user.role, name: user.name },
            process.env.JWT_SECRET,
            { expiresIn: "1d" }
        );

        res.json({
            success: true,
            token,
            message: "Login successful"
        });
    } catch (err) {
        console.error("Login error:", err?.message || err);
        res.status(500).json({ success: false, message: "Server error" });
    }
});

/* VERIFY OWNER / ADMIN LOGIN 7-DIGIT ONE-USE OTP */
router.post("/verify-admin-login-otp", async (req, res) => {
    try {
        const identifier = normalizeIdentifier(req.body?.identifier);
        const otp = String(req.body?.otp || "").trim();

        if (!identifier || !otp) {
            return res.status(400).json({ success: false, message: "Admin identifier and 7-digit OTP required" });
        }

        const user = await User.findOne({ identifier });
        if (!user || user.role !== "admin" || !isAllowedAdminIdentifier(user.identifier)) {
            return res.status(403).json({ success: false, message: "Unauthorized" });
        }

        const lock = getLockStatus(user);
        if (lock.locked) {
            return res.status(423).json({
                success: false,
                locked: true,
                retryAfterMinutes: lock.remainingMinutes,
                message: `Account locked for ${lock.remainingMinutes} more minute(s) after 5 failed attempts.`
            });
        }

        const consumed = await consumeSingleUseOtp(user.identifier, otp, "admin-login");
        if (!consumed) {
            const attempt = await recordFailedAttempt(user);
            if (attempt.lockedNow) {
                return res.status(423).json({
                    success: false,
                    locked: true,
                    retryAfterMinutes: 30,
                    message: "5 failed OTP attempts reached. Account locked for 30 minutes."
                });
            }
            return res.status(400).json({
                success: false,
                attemptsRemaining: attempt.attemptsLeft,
                message: `Invalid, expired, or already used 7-digit OTP (${attempt.attemptsLeft} attempt${attempt.attemptsLeft === 1 ? "" : "s"} left)`
            });
        }

        await clearLoginAttempts(user._id);

        const token = jwt.sign(
            { id: user._id, role: user.role, name: user.name },
            process.env.JWT_SECRET,
            { expiresIn: "12h" }
        );

        res.json({
            success: true,
            token,
            message: "Owner verification complete"
        });
    } catch (err) {
        console.error("Verify admin OTP error:", err?.message || err);
        res.status(500).json({ success: false, message: "Server error" });
    }
});

/* RESET PASSWORD — User (no OTP, blocks admin accounts & locked accounts) */
router.post("/reset-password", async (req, res) => {
    try {
        let { identifier, name, newPassword } = req.body;
        identifier = normalizeIdentifier(identifier);
        name = String(name || "").trim();

        if (!identifier || !name || !newPassword) {
            return res.status(400).json({
                success: false,
                message: "Registered name, identifier, and new password are required"
            });
        }

        if (!isStrongPassword(newPassword)) {
            return res.status(400).json({
                success: false,
                message: "Password must be at least 6 characters with uppercase, number, and symbol"
            });
        }

        const user = await User.findOne({ identifier });
        if (!user) {
            return res.status(404).json({ success: false, message: "Account details do not match" });
        }

        if (user.role === "admin") {
            return res.status(403).json({
                success: false,
                message: "Admin accounts must reset password via 7-digit email OTP verification"
            });
        }

        const lock = getLockStatus(user);
        if (lock.locked) {
            return res.status(423).json({
                success: false,
                locked: true,
                retryAfterMinutes: lock.remainingMinutes,
                message: `Account is locked. Try again in ${lock.remainingMinutes} minute(s).`
            });
        }

        if ((user.name || "").trim().toLowerCase() !== name.toLowerCase()) {
            await recordFailedAttempt(user);
            return res.status(400).json({
                success: false,
                message: "Account details do not match"
            });
        }

        const hash = await bcrypt.hash(newPassword, 12);
        await User.updateOne(
            { _id: user._id },
            { $set: { password: hash, failedLoginAttempts: 0, lockUntil: null } }
        );

        res.json({ success: true, message: "Password updated successfully" });
    } catch (err) {
        console.error("Reset password error:", err?.message || err);
        res.status(500).json({ success: false, message: "Server error" });
    }
});

/* CHANGE PASSWORD — Logged-in user */
router.post("/change-password", auth, async (req, res) => {
    try {
        const { newPassword } = req.body;

        if (!isStrongPassword(newPassword)) {
            return res.status(400).json({
                success: false,
                message: "Password must be at least 6 characters with uppercase, number, and symbol"
            });
        }

        if (req.user.role === "admin") {
            return res.status(403).json({
                success: false,
                message: "Admin password changes require 7-digit email OTP verification"
            });
        }

        const hash = await bcrypt.hash(newPassword, 12);
        await User.updateOne({ _id: req.user.id }, { $set: { password: hash } });

        res.json({ success: true, message: "Password changed" });
    } catch (err) {
        console.error("Change password error:", err?.message || err);
        res.status(500).json({ success: false, message: "Server error" });
    }
});

/* GET CURRENT USER */
router.get("/me", auth, async (req, res) => {
    try {
        const user = await User.findById(req.user.id).select("name identifier role createdAt").lean();
        if (!user) {
            return res.status(404).json({ success: false, message: "User not found" });
        }
        res.json({ success: true, user });
    } catch (err) {
        console.error("Fetch /me error:", err?.message || err);
        res.status(500).json({ success: false, message: "Server error" });
    }
});

/* ADMIN CHANGE PASSWORD — Requires authenticated admin + atomic 7-digit single-use OTP */
router.post("/admin-change-password-direct", auth, async (req, res) => {
    try {
        const { otp, newPassword } = req.body;
        const user = await User.findById(req.user.id);

        if (!user || user.role !== "admin" || !isAllowedAdminIdentifier(user.identifier)) {
            return res.status(403).json({ success: false, message: "Unauthorized" });
        }

        if (!isStrongPassword(newPassword)) {
            return res.status(400).json({
                success: false,
                message: "Password must be at least 6 characters with uppercase, number, and symbol"
            });
        }

        const consumed = await consumeSingleUseOtp(user.identifier, otp);
        if (!consumed) {
            return res.status(400).json({
                success: false,
                message: "Invalid, expired, or already used 7-digit OTP"
            });
        }

        const hash = await bcrypt.hash(newPassword, 12);
        await User.updateOne({ _id: user._id }, { $set: { password: hash } });

        res.json({ success: true, message: "Admin password updated" });
    } catch (err) {
        console.error("Admin change password error:", err?.message || err);
        res.status(500).json({ success: false, message: "Server error" });
    }
});

/* ADMIN FORGOT PASSWORD — Send 7-digit one-use OTP (2-minute TTL) */
router.post("/admin-forgot-otp", async (req, res) => {
    try {
        const identifier = normalizeIdentifier(req.body?.identifier);

        if (!identifier) {
            return res.status(400).json({ success: false, message: "Admin email required" });
        }

        const user = await User.findOne({ identifier });
        if (!user || user.role !== "admin" || !isAllowedAdminIdentifier(user.identifier)) {
            return res.status(404).json({ success: false, message: "Admin account not found" });
        }

        const { otp, expiresInSeconds } = await createSingleUseOtp(identifier, "admin-forgot");
        const html = buildOtpEmailHtml({
            purpose: "admin-forgot",
            otp,
            recipientName: user.name
        });

        const job = await jobQueue.enqueue("send-email", {
            to: identifier,
            subject: "Admin Password Reset 7-Digit OTP - Verma Enterprises",
            html
        });

        res.json({
            success: true,
            queued: true,
            jobId: job.jobId,
            expiresInSeconds,
            message: "7-digit OTP sent to admin email (valid 2 minutes, one-use only)"
        });
    } catch (err) {
        console.error("Admin forgot OTP error:", err?.message || err);
        res.status(500).json({ success: false, message: "Server error" });
    }
});

/* ADMIN FORGOT PASSWORD — Verify 7-digit single-use OTP + Reset */
router.post("/admin-forgot-reset", async (req, res) => {
    try {
        const identifier = normalizeIdentifier(req.body?.identifier);
        const otp = String(req.body?.otp || "").trim();
        const newPassword = String(req.body?.newPassword || "");

        if (!identifier || !otp || !newPassword) {
            return res.status(400).json({ success: false, message: "All fields required" });
        }

        if (!isStrongPassword(newPassword)) {
            return res.status(400).json({
                success: false,
                message: "Password must be at least 6 characters with uppercase, number, and symbol"
            });
        }

        const user = await User.findOne({ identifier });
        if (!user || user.role !== "admin" || !isAllowedAdminIdentifier(user.identifier)) {
            return res.status(404).json({ success: false, message: "Admin account not found" });
        }

        const lock = getLockStatus(user);
        if (lock.locked) {
            return res.status(423).json({
                success: false,
                locked: true,
                retryAfterMinutes: lock.remainingMinutes,
                message: `Account locked for ${lock.remainingMinutes} more minute(s) after failed attempts.`
            });
        }

        const consumed = await consumeSingleUseOtp(identifier, otp, "admin-forgot");
        if (!consumed) {
            const attempt = await recordFailedAttempt(user);
            if (attempt.lockedNow) {
                return res.status(423).json({
                    success: false,
                    locked: true,
                    retryAfterMinutes: 30,
                    message: "5 failed OTP attempts reached. Account locked for 30 minutes."
                });
            }
            return res.status(400).json({
                success: false,
                attemptsRemaining: attempt.attemptsLeft,
                message: `Invalid, expired, or already used 7-digit OTP (${attempt.attemptsLeft} left)`
            });
        }

        const hash = await bcrypt.hash(newPassword, 12);
        await User.updateOne(
            { _id: user._id },
            { $set: { password: hash, failedLoginAttempts: 0, lockUntil: null } }
        );

        res.json({ success: true, message: "Admin password reset successfully" });
    } catch (err) {
        console.error("Admin forgot reset error:", err?.message || err);
        res.status(500).json({ success: false, message: "Server error" });
    }
});

module.exports = router;
