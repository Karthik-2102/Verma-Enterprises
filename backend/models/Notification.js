const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null,
        index: true
    },

    isBroadcast: {
        type: Boolean,
        default: false,
        index: true
    },

    type: {
        type: String,
        enum: ["order", "service", "card", "payment", "reminder"],
        default: "order"
    },

    title: {
        type: String,
        required: true,
        trim: true
    },

    message: {
        type: String,
        required: true,
        trim: true
    },

    stage: {
        type: String,
        default: ""
    },

    orderId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Order",
        default: null
    },

    readBy: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: "User"
    }],

    dismissedBy: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: "User"
    }]
}, {
    timestamps: true
});

notificationSchema.index({ createdAt: -1 });

module.exports = mongoose.models.Notification || mongoose.model("Notification", notificationSchema);
