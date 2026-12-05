const express = require("express");
const router = express.Router();
const Job = require("../models/Job");
const jobQueue = require("../utils/jobQueue");
const authMiddleware = require("../middleware/authMiddleware");
const adminMiddleware = require("../middleware/adminMiddleware");

/* Public queue summary (lightweight health/telemetry) */
router.get("/stats", authMiddleware, adminMiddleware, (req, res) => {
    res.json({ success: true, queue: jobQueue.stats() });
});

/* Poll individual background job status (authenticated owner or admin) */
router.get("/:id", authMiddleware, async (req, res) => {
    try {
        const job = await Job.findById(req.params.id).lean();
        if (!job) {
            return res.status(404).json({ success: false, message: "Job not found" });
        }
        if (job.ownerId && String(job.ownerId) !== String(req.user.id) && req.user.role !== "admin") {
            return res.status(403).json({ success: false, message: "Forbidden" });
        }
        res.json({
            success: true,
            job: {
                id: String(job._id),
                type: job.type,
                status: job.status,
                progress: job.progress,
                resultMeta: job.resultMeta,
                error: job.error,
                downloadReady: job.status === "completed" && !!jobQueue.getArtifact(job._id)
            }
        });
    } catch (err) {
        console.error("Get job status error:", err);
        res.status(500).json({ success: false, message: "Server error" });
    }
});

/* Download generated artifact once queued job finishes */
router.get("/:id/download", authMiddleware, async (req, res) => {
    try {
        const job = await Job.findById(req.params.id).lean();
        if (!job) {
            return res.status(404).json({ success: false, message: "Job not found" });
        }
        if (job.ownerId && String(job.ownerId) !== String(req.user.id) && req.user.role !== "admin") {
            return res.status(403).json({ success: false, message: "Forbidden" });
        }

        const artifact = jobQueue.getArtifact(job._id);
        if (!artifact) {
            return res.status(404).json({ success: false, message: "Generated file expired or not ready yet" });
        }

        res.setHeader("Content-Type", artifact.contentType);
        res.setHeader("Content-Disposition", `attachment; filename="${artifact.filename}"`);
        res.send(artifact.buffer);
    } catch (err) {
        console.error("Download job artifact error:", err);
        res.status(500).json({ success: false, message: "Server error" });
    }
});

module.exports = router;
