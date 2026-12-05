const mongoose = require("mongoose");

const otpSchema = new mongoose.Schema({
    identifier: {
        type: String,
        required: true,
        trim: true,
        lowercase: true,
        index: true
    },
    otp: {
        type: String,
        required: true
    },
    purpose: {
        type: String,
        default: "general",
        index: true
    },
    used: {
        type: Boolean,
        default: false
    },
    createdAt: {
        type: Date,
        default: Date.now,
        expires: 120 // 2 minutes (120 seconds)
    }
});

module.exports = mongoose.models.Otp || mongoose.model("Otp", otpSchema);
