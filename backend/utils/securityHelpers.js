const crypto = require("crypto");
const Otp = require("../models/Otp");
const User = require("../models/User");

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 30 * 60 * 1000; // 30 minutes
const OTP_LENGTH = 7;
const OTP_TTL_SECONDS = 120; // 2 minutes
const OTP_TTL_MS = OTP_TTL_SECONDS * 1000;

function normalizeIdentifier(raw) {
    return String(raw || "").trim().toLowerCase();
}

function generateOtpCode() {
    return crypto.randomInt(1000000, 10000000).toString();
}

function isValidOtpFormat(otp) {
    return /^\d{7}$/.test(String(otp || "").trim());
}

function isStrongPassword(password) {
    if (typeof password !== "string" || password.length < 6) return false;
    return /[A-Z]/.test(password) && /\d/.test(password) && /[^A-Za-z0-9]/.test(password);
}

/**
 * Optional allowlist from environment (ADMIN_EMAIL=owner@domain.com,second@domain.com).
 * When configured, restricts admin login and admin password recovery strictly to those emails.
 */
function isAllowedAdminIdentifier(identifier) {
    const allowRaw = process.env.ADMIN_EMAIL || "";
    if (!allowRaw.trim()) return true;
    const allowed = allowRaw
        .split(",")
        .map(v => normalizeIdentifier(v))
        .filter(Boolean);
    if (!allowed.length) return true;
    return allowed.includes(normalizeIdentifier(identifier));
}

function maskEmail(email) {
    const str = String(email || "").trim();
    const parts = str.split("@");
    if (parts.length !== 2) return str;
    const local = parts[0];
    const shown = local.length <= 2 ? local[0] || "*" : `${local.slice(0, 2)}***`;
    return `${shown}@${parts[1]}`;
}

function getLockStatus(user) {
    if (!user?.lockUntil) {
        return { locked: false, remainingMs: 0, remainingMinutes: 0 };
    }
    const remainingMs = new Date(user.lockUntil).getTime() - Date.now();
    if (remainingMs <= 0) {
        return { locked: false, remainingMs: 0, remainingMinutes: 0 };
    }
    return {
        locked: true,
        remainingMs,
        remainingMinutes: Math.max(1, Math.ceil(remainingMs / 60000))
    };
}

async function recordFailedAttempt(user) {
    const lockActive = user.lockUntil && new Date(user.lockUntil).getTime() <= Date.now();
    const prevAttempts = lockActive ? 0 : (user.failedLoginAttempts || 0);
    const nextAttempts = prevAttempts + 1;

    if (nextAttempts >= MAX_FAILED_ATTEMPTS) {
        const lockUntil = new Date(Date.now() + LOCKOUT_DURATION_MS);
        await User.updateOne(
            { _id: user._id },
            { $set: { failedLoginAttempts: MAX_FAILED_ATTEMPTS, lockUntil } }
        );
        return {
            lockedNow: true,
            attemptsLeft: 0,
            remainingMinutes: 30,
            lockUntil
        };
    }

    await User.updateOne(
        { _id: user._id },
        { $set: { failedLoginAttempts: nextAttempts, lockUntil: null } }
    );
    return {
        lockedNow: false,
        attemptsLeft: MAX_FAILED_ATTEMPTS - nextAttempts,
        remainingMinutes: 0,
        lockUntil: null
    };
}

async function clearLoginAttempts(userId) {
    await User.updateOne(
        { _id: userId },
        { $set: { failedLoginAttempts: 0, lockUntil: null, lastLoginAt: new Date() } }
    );
}

/**
 * Create a single-use 7-digit OTP valid for 2 minutes.
 * Clears previous unused OTPs for the same identifier & purpose so only one active code exists.
 */
async function createSingleUseOtp(identifier, purpose = "general") {
    const norm = normalizeIdentifier(identifier);
    const otp = generateOtpCode();
    await Otp.deleteMany({ identifier: norm, purpose });
    await Otp.create({
        identifier: norm,
        otp,
        purpose,
        used: false,
        createdAt: new Date()
    });
    return { otp, expiresInSeconds: OTP_TTL_SECONDS };
}

/**
 * Atomically verify and consume a 7-digit one-use OTP within the 2-minute expiry window.
 */
async function consumeSingleUseOtp(identifier, otp, purpose = null) {
    const norm = normalizeIdentifier(identifier);
    const code = String(otp || "").trim();
    if (!norm || !isValidOtpFormat(code)) return null;

    const cutoff = new Date(Date.now() - OTP_TTL_MS);
    const query = {
        identifier: norm,
        otp: code,
        used: false,
        createdAt: { $gte: cutoff }
    };
    if (purpose) query.purpose = purpose;

    const consumed = await Otp.findOneAndUpdate(
        query,
        { $set: { used: true } },
        { new: false }
    );
    if (!consumed) return null;

    await Otp.deleteOne({ _id: consumed._id }).catch(() => {});
    return consumed;
}

module.exports = {
    MAX_FAILED_ATTEMPTS,
    LOCKOUT_DURATION_MS,
    OTP_LENGTH,
    OTP_TTL_SECONDS,
    OTP_TTL_MS,
    normalizeIdentifier,
    generateOtpCode,
    isValidOtpFormat,
    isStrongPassword,
    isAllowedAdminIdentifier,
    maskEmail,
    getLockStatus,
    recordFailedAttempt,
    clearLoginAttempts,
    createSingleUseOtp,
    consumeSingleUseOtp
};
