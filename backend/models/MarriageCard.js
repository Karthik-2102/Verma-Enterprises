const mongoose = require("mongoose");

const marriageCardSchema = new mongoose.Schema({
    title: {
        type: String,
        required: true,
        trim: true
    },
    code: {
        type: String,
        trim: true,
        default: ""
    },
    price: {
        type: Number,
        required: true,
        min: 0
    },
    priceUnit: {
        type: String,
        enum: ["per card", "per 50 cards", "per 100 cards"],
        default: "per card"
    },
    minOrderQty: {
        type: Number,
        default: 100,
        min: 100
    },
    stock: {
        type: Number,
        default: 1500,
        min: 0
    },
    actualSize: {
        type: String,
        required: true,
        trim: true
    },
    paperFinish: {
        type: String,
        trim: true,
        default: "300 GSM Velvet Cardstock"
    },
    description: {
        type: String,
        trim: true,
        default: ""
    },
    imageUrl: {
        type: String,
        required: true
    },
    galleryUrls: {
        type: [String],
        default: []
    },
    isActive: {
        type: Boolean,
        default: true,
        index: true
    }
}, {
    timestamps: true
});

marriageCardSchema.index({ isActive: 1, createdAt: -1 });

module.exports = mongoose.models.MarriageCard || mongoose.model("MarriageCard", marriageCardSchema);
