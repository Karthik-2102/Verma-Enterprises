const mongoose = require("mongoose");

const TIMELINE_STAGES = [
    "Order Placed",
    "Documents Verified",
    "Processing",
    "Ready for Delivery",
    "Completed"
];

const CARD_TIMELINE_STAGES = [
    "Order Placed",
    "Design Proof",
    "Printing",
    "Ready for Delivery",
    "Completed"
];

const ALL_TIMELINE_STAGES = Array.from(new Set([...TIMELINE_STAGES, ...CARD_TIMELINE_STAGES]));

const orderSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },

    orderType: {
        type: String,
        enum: ["service", "marriage-card"],
        default: "service"
    },

    service: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Service",
        default: null
    },

    card: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "MarriageCard",
        default: null
    },

    cardOrderDetails: {
        cardTitle:   { type: String, default: "" },
        cardCode:    { type: String, default: "" },
        actualSize:  { type: String, default: "" },
        paperFinish: { type: String, default: "" },
        imageUrl:    { type: String, default: "" },
        quantity:    { type: Number, default: 0 },
        unitPrice:   { type: Number, default: 0 },
        priceUnit:   { type: String, default: "per card" },
        totalPrice:  { type: Number, default: 0 },
        printNotes:  { type: String, default: "" }
    },

    files: [{
        type: String
    }],

    finalWorkFile: {
        type: String,
        default: ""
    },

    finalWorkFiles: [{
        type: String
    }],

    status: {
        type: String,
        enum: ["pending", "completed", "rejected"],
        default: "pending"
    },

    timelineStage: {
        type: String,
        enum: ALL_TIMELINE_STAGES,
        default: "Order Placed"
    },

    timelineHistory: [{
        stage: { type: String },
        updatedAt: { type: Date, default: Date.now }
    }],

    reason: {
        type: String,
        default: ""
    },

    paymentStatus: {
        type: String,
        enum: ["unpaid", "advance", "paid"],
        default: "unpaid"
    },

    paidAmount: {
        type: Number,
        default: 0,
        min: 0
    },

    paymentUpdatedAt: {
        type: Date,
        default: null
    },

    archived: {
        type: Boolean,
        default: false
    },

    archivedAt: {
        type: Date,
        default: null
    }
}, {
    timestamps: true
});

orderSchema.index({ user: 1 });
orderSchema.index({ status: 1 });
orderSchema.index({ archived: 1 });
orderSchema.index({ paymentStatus: 1 });
orderSchema.index({ createdAt: -1 });

module.exports = mongoose.model("Order", orderSchema);
module.exports.TIMELINE_STAGES = TIMELINE_STAGES;
module.exports.CARD_TIMELINE_STAGES = CARD_TIMELINE_STAGES;
