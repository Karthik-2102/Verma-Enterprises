const express = require("express");
const router = express.Router();
const MarriageCard = require("../models/MarriageCard");
const authMiddleware = require("../middleware/authMiddleware");
const adminMiddleware = require("../middleware/adminMiddleware");
const { upload } = require("../middleware/uploadMiddleware");
const { emitBroadcastNotification } = require("../utils/notificationHub");

function parseNumber(val, fallback = 0) {
    const num = Number(val);
    return Number.isFinite(num) && num >= 0 ? num : fallback;
}

function extractCloudinaryUrls(files) {
    return (files || [])
        .map(f => f?.secure_url || f?.path || "")
        .filter(u => /^https?:\/\//i.test(u));
}

// Public catalog of active marriage card samples
router.get("/", async (req, res) => {
    try {
        const cards = await MarriageCard.find({ isActive: true })
            .sort({ createdAt: -1 })
            .lean();
        res.setHeader("Cache-Control", "public, max-age=20, stale-while-revalidate=40");
        res.json({ success: true, cards });
    } catch (err) {
        console.error("Fetch public cards error:", err?.message || err);
        res.status(500).json({ success: false, message: "Server error" });
    }
});

// Admin list of all marriage cards (including hidden or out-of-stock)
router.get("/admin", authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const cards = await MarriageCard.find().sort({ createdAt: -1 }).lean();
        res.json({ success: true, cards });
    } catch (err) {
        console.error("Fetch admin cards error:", err?.message || err);
        res.status(500).json({ success: false, message: "Server error" });
    }
});

// Owner/Admin creates a new marriage card sample
router.post(
    "/",
    authMiddleware,
    adminMiddleware,
    upload.array("cardImages", 6),
    async (req, res) => {
        try {
            const {
                title,
                code,
                price,
                priceUnit,
                minOrderQty,
                stock,
                actualSize,
                paperFinish,
                description
            } = req.body;

            if (!title || !String(title).trim()) {
                return res.status(400).json({ success: false, message: "Card title is required" });
            }
            if (!actualSize || !String(actualSize).trim()) {
                return res.status(400).json({ success: false, message: "Actual card size is required" });
            }

            const uploaded = extractCloudinaryUrls(req.files);
            if (!uploaded.length) {
                return res.status(400).json({ success: false, message: "Upload at least one card photo to Cloudinary" });
            }

            const genCode = code && String(code).trim()
                ? String(code).trim().toUpperCase()
                : `SC-${Math.floor(1000 + Math.random() * 9000)}`;

            const parsedStock = (stock !== undefined && stock !== "")
                ? Math.max(0, parseInt(stock, 10) || 0)
                : 1500;

            const card = await MarriageCard.create({
                title: String(title).trim(),
                code: genCode,
                price: parseNumber(price, 0),
                priceUnit: ["per card", "per 50 cards", "per 100 cards"].includes(priceUnit) ? priceUnit : "per card",
                minOrderQty: Math.max(100, parseInt(minOrderQty, 10) || 100),
                stock: parsedStock,
                actualSize: String(actualSize).trim(),
                paperFinish: String(paperFinish || "300 GSM Velvet Cardstock").trim(),
                description: String(description || "").trim(),
                imageUrl: uploaded[0],
                galleryUrls: uploaded,
                isActive: true
            });

            emitBroadcastNotification({
                type: "card",
                title: `New Shaadi Card Sample: ${card.title}`,
                message: `Size: ${card.actualSize} · Starts at Rs. ${Number(card.price || 0).toLocaleString("en-IN")} (${card.priceUnit}).`
            });

            res.status(201).json({ success: true, card });
        } catch (err) {
            console.error("Create card error:", err?.message || err);
            res.status(500).json({ success: false, message: "Failed to save marriage card" });
        }
    }
);

// Owner/Admin updates card details, pricing, stock, size, or photos
router.put(
    "/:id",
    authMiddleware,
    adminMiddleware,
    upload.array("cardImages", 6),
    async (req, res) => {
        try {
            const existing = await MarriageCard.findById(req.params.id);
            if (!existing) {
                return res.status(404).json({ success: false, message: "Card not found" });
            }

            const {
                title,
                code,
                price,
                priceUnit,
                minOrderQty,
                stock,
                actualSize,
                paperFinish,
                description,
                isActive
            } = req.body;

            const updates = {};
            if (title !== undefined && String(title).trim()) updates.title = String(title).trim();
            if (code !== undefined) updates.code = String(code).trim().toUpperCase();
            if (price !== undefined) updates.price = parseNumber(price, existing.price);
            if (["per card", "per 50 cards", "per 100 cards"].includes(priceUnit)) updates.priceUnit = priceUnit;
            if (minOrderQty !== undefined) {
                updates.minOrderQty = Math.max(100, parseInt(minOrderQty, 10) || Math.max(100, existing.minOrderQty || 100));
            }
            if (stock !== undefined) updates.stock = Math.max(0, parseInt(stock, 10) || 0);
            if (actualSize !== undefined && String(actualSize).trim()) updates.actualSize = String(actualSize).trim();
            if (paperFinish !== undefined) updates.paperFinish = String(paperFinish).trim();
            if (description !== undefined) updates.description = String(description).trim();
            if (isActive !== undefined) updates.isActive = isActive === true || isActive === "true";

            const uploaded = extractCloudinaryUrls(req.files);
            if (uploaded.length) {
                updates.imageUrl = uploaded[0];
                updates.galleryUrls = uploaded;
            }

            const card = await MarriageCard.findByIdAndUpdate(
                req.params.id,
                { $set: updates },
                { new: true }
            );

            res.json({ success: true, card });
        } catch (err) {
            console.error("Update card error:", err?.message || err);
            res.status(500).json({ success: false, message: "Failed to update marriage card" });
        }
    }
);

// Owner/Admin inline stock and price update
router.patch("/:id/stock", authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const updates = {};
        if (req.body.stock !== undefined) {
            updates.stock = Math.max(0, parseInt(req.body.stock, 10) || 0);
        }
        if (req.body.price !== undefined) {
            updates.price = parseNumber(req.body.price, 0);
        }
        if (req.body.isActive !== undefined) {
            updates.isActive = Boolean(req.body.isActive);
        }

        const card = await MarriageCard.findByIdAndUpdate(
            req.params.id,
            { $set: updates },
            { new: true }
        );

        if (!card) {
            return res.status(404).json({ success: false, message: "Card not found" });
        }

        res.json({ success: true, card });
    } catch (err) {
        console.error("Quick stock update error:", err?.message || err);
        res.status(500).json({ success: false, message: "Failed to update stock" });
    }
});

// Owner/Admin deletes a marriage card sample
router.delete("/:id", authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const card = await MarriageCard.findByIdAndDelete(req.params.id);
        if (!card) {
            return res.status(404).json({ success: false, message: "Card not found" });
        }
        res.json({ success: true });
    } catch (err) {
        console.error("Delete card error:", err?.message || err);
        res.status(500).json({ success: false, message: "Failed to delete card" });
    }
});

module.exports = router;
