const express = require("express");
const router = express.Router();
const User = require("../models/User");
const jobQueue = require("../utils/jobQueue");
const { buildOtpEmailHtml } = require("../utils/emailTemplates");
const {
    normalizeIdentifier,
    createSingleUseOtp,
    consumeSingleUseOtp
} = require("../utils/securityHelpers");

/* Send single-use 7-digit OTP (2-minute validity) */
router.post("/send-otp", async (req, res) => {
    try {
        const identifier = normalizeIdentifier(req.body?.identifier);
        const purpose = String(req.body?.purpose || "general").trim() || "general";

        if (!identifier || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier)) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid email address"
            });
        }

        const user = await User.findOne({ identifier }).select("name").lean();
        const { otp, expiresInSeconds } = await createSingleUseOtp(identifier, purpose);
        const html = buildOtpEmailHtml({
            purpose,
            otp,
            recipientName: user?.name || ""
        });

        const job = await jobQueue.enqueue("send-email", {
            to: identifier,
            subject: "7-Digit Verification Code - Verma Enterprises",
            html
        });

        res.json({
            success: true,
            queued: true,
            jobId: job.jobId,
            expiresInSeconds,
            message: "7-digit verification OTP sent (valid for 2 minutes, one-use only)"
        });
    } catch (err) {
        console.error("OTP SEND ERROR:", err?.message || err);
        res.status(500).json({
            success: false,
            message: "Server error"
        });
    }
});

/* Verify & consume single-use 7-digit OTP */
router.post("/verify-otp", async (req, res) => {
    try {
        const identifier = normalizeIdentifier(req.body?.identifier);
        const otp = String(req.body?.otp || "").trim();
        const purpose = req.body?.purpose ? String(req.body.purpose).trim() : null;

        const consumed = await consumeSingleUseOtp(identifier, otp, purpose);

        if (!consumed) {
            return res.status(400).json({
                success: false,
                message: "Invalid, expired, or already used 7-digit OTP"
            });
        }

        res.json({
            success: true,
            message: "OTP verified"
        });
    } catch (err) {
        console.error("OTP VERIFY ERROR:", err?.message || err);
        res.status(500).json({
            success: false,
            message: "Server error"
        });
    }
});

module.exports = router;
