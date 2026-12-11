const mongoose = require("mongoose");

/* User Schema */
const userSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        trim: true
    },

    identifier: {
        type: String,
        required: true,
        unique: true,
        trim: true,
        lowercase: true
    },

    password: {
        type: String,
        required: true
    },

    role: {
        type: String,
        enum: ["user", "admin"],
        default: "user"
    },

    failedLoginAttempts: {
        type: Number,
        default: 0
    },

    lockUntil: {
        type: Date,
        default: null
    },

    lastLoginAt: {
        type: Date,
        default: null
    },

    telegramChatId: {
        type: String,
        default: "",
        trim: true
    },

    telegramUsername: {
        type: String,
        default: "",
        trim: true
    },

    telegramLinkCode: {
        type: String,
        default: "",
        trim: true
    },

    telegramLinkedAt: {
        type: Date,
        default: null
    }
}, {
    timestamps: true
});

userSchema.index({ telegramChatId: 1 });
userSchema.index({ telegramLinkCode: 1 });

const User = mongoose.models.User || mongoose.model("User", userSchema);

module.exports = User;
