const mongoose = require("mongoose");

const jobSchema = new mongoose.Schema({
    type: {
        type: String,
        required: true,
        index: true
    },
    status: {
        type: String,
        enum: ["queued", "processing", "completed", "failed"],
        default: "queued",
        index: true
    },
    progress: {
        type: Number,
        default: 0,
        min: 0,
        max: 100
    },
    payload: {
        type: mongoose.Schema.Types.Mixed,
        default: {}
    },
    resultMeta: {
        type: mongoose.Schema.Types.Mixed,
        default: null
    },
    error: {
        type: String,
        default: ""
    },
    attempts: {
        type: Number,
        default: 0
    },
    maxAttempts: {
        type: Number,
        default: 3
    },
    ownerId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null,
        index: true
    },
    expiresAt: {
        type: Date,
        default: () => new Date(Date.now() + 24 * 60 * 60 * 1000)
    }
}, {
    timestamps: true
});

/* Auto-expire old jobs after 24 hours so MongoDB stays lean */
jobSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.models.Job || mongoose.model("Job", jobSchema);
