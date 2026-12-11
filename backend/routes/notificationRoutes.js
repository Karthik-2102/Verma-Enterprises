const crypto = require("crypto");
const express = require("express");
const jwt = require("jsonwebtoken");
const router = express.Router();

const User = require("../models/User");
const Order = require("../models/Order");
const Notification = require("../models/Notification");
const authMiddleware = require("../middleware/authMiddleware");
const adminMiddleware = require("../middleware/adminMiddleware");
const {
    subscribeSseClient,
    unsubscribeSseClient,
    writeSseEvent,
    serializeNotification,
    emitOrderNotification,
    emitBroadcastNotification,
    buildOrderMessageText
} = require("../utils/notificationHub");
const {
    isTelegramConfigured,
    getBotUsername,
    syncTelegramUpdatesForUser,
    handleTelegramWebhookUpdate
} = require("../utils/telegramNotifier");

async function ensureUserLinkCode(userId) {
    const user = await User.findById(userId).select("_id name telegramChatId telegramUsername telegramLinkCode");
    if (!user) return null;
    if (!user.telegramLinkCode) {
        user.telegramLinkCode = `VE_${crypto.randomBytes(6).toString("hex")}`;
        await user.save();
    }
    return user;
}

/* Real-time Server-Sent Events stream for authenticated customer tabs */
router.get("/stream", async (req, res) => {
    const rawToken = String(req.query.token || req.headers.authorization || "").trim();
    const token = rawToken.startsWith("Bearer ") ? rawToken.slice(7).trim() : rawToken;
    if (!token) {
        return res.status(401).json({ success: false, message: "Authentication required" });
    }

    let userId = "";
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const user = await User.findById(decoded.id).select("_id role").lean();
        if (!user) return res.status(401).json({ success: false, message: "Account inactive" });
        userId = String(user._id);
    } catch {
        return res.status(401).json({ success: false, message: "Invalid or expired token" });
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    subscribeSseClient(userId, res);
    writeSseEvent(res, "connected", { ok: true, userId });

    const pingTimer = setInterval(() => {
        try { res.write(": ping\n\n"); } catch {}
    }, 25000);

    req.on("close", () => {
        clearInterval(pingTimer);
        unsubscribeSseClient(userId, res);
    });
});

/* Fetch customer notifications + unread count + Telegram link status */
router.get("/", authMiddleware, async (req, res) => {
    try {
        const uid = req.user.id;
        const [docs, user, botUsername] = await Promise.all([
            Notification.find({
                $or: [{ user: uid }, { isBroadcast: true }],
                dismissedBy: { $ne: uid }
            })
                .sort({ createdAt: -1 })
                .limit(35)
                .lean(),
            User.findById(uid).select("telegramChatId telegramUsername telegramLinkCode").lean(),
            getBotUsername()
        ]);

        const notifications = docs.map(d => serializeNotification(d, uid));
        const unreadCount = notifications.filter(n => !n.isRead).length;

        res.json({
            success: true,
            notifications,
            unreadCount,
            telegram: {
                configured: isTelegramConfigured(),
                botUsername,
                linked: Boolean(user?.telegramChatId),
                telegramUsername: user?.telegramUsername || "",
                linkCode: user?.telegramLinkCode || ""
            }
        });
    } catch (err) {
        console.error("Get notifications error:", err?.message || err);
        res.status(500).json({ success: false, message: "Failed to load notifications" });
    }
});

/* Mark all visible notifications read for current user */
router.put("/read-all", authMiddleware, async (req, res) => {
    try {
        const uid = req.user.id;
        await Notification.updateMany(
            {
                $or: [{ user: uid }, { isBroadcast: true }],
                dismissedBy: { $ne: uid },
                readBy: { $ne: uid }
            },
            { $addToSet: { readBy: uid } }
        );
        res.json({ success: true });
    } catch (err) {
        console.error("Mark all read error:", err?.message || err);
        res.status(500).json({ success: false, message: "Failed to mark read" });
    }
});

/* Mark single notification read */
router.put("/:id/read", authMiddleware, async (req, res) => {
    try {
        const uid = req.user.id;
        const doc = await Notification.findById(req.params.id).select("user isBroadcast").lean();
        if (!doc) return res.status(404).json({ success: false, message: "Notification not found" });
        if (!doc.isBroadcast && String(doc.user) !== String(uid)) {
            return res.status(403).json({ success: false, message: "Forbidden" });
        }

        await Notification.updateOne({ _id: req.params.id }, { $addToSet: { readBy: uid } });
        res.json({ success: true });
    } catch (err) {
        console.error("Mark single read error:", err?.message || err);
        res.status(500).json({ success: false, message: "Failed to mark read" });
    }
});

/* Dismiss single notification for current user */
router.delete("/:id", authMiddleware, async (req, res) => {
    try {
        const uid = req.user.id;
        const doc = await Notification.findById(req.params.id).select("user isBroadcast").lean();
        if (!doc) return res.status(404).json({ success: false, message: "Notification not found" });
        if (!doc.isBroadcast && String(doc.user) !== String(uid)) {
            return res.status(403).json({ success: false, message: "Forbidden" });
        }

        await Notification.updateOne({ _id: req.params.id }, { $addToSet: { dismissedBy: uid } });
        res.json({ success: true });
    } catch (err) {
        console.error("Dismiss notification error:", err?.message || err);
        res.status(500).json({ success: false, message: "Failed to remove notification" });
    }
});

/* Customer: generate deep link to connect Telegram Bot */
router.post("/telegram/connect", authMiddleware, async (req, res) => {
    try {
        const user = await ensureUserLinkCode(req.user.id);
        if (!user) return res.status(404).json({ success: false, message: "User not found" });

        const configured = isTelegramConfigured();
        const botUsername = await getBotUsername();
        const linkUrl = botUsername
            ? `https://t.me/${botUsername}?start=${encodeURIComponent(user.telegramLinkCode)}`
            : "";

        res.json({
            success: true,
            configured,
            botUsername,
            linked: Boolean(user.telegramChatId),
            telegramUsername: user.telegramUsername || "",
            linkCode: user.telegramLinkCode,
            linkUrl
        });
    } catch (err) {
        console.error("Telegram connect error:", err?.message || err);
        res.status(500).json({ success: false, message: "Failed to prepare Telegram link" });
    }
});

/* Customer: verify Telegram link via getUpdates fallback (helpful when webhook is off/local) */
router.post("/telegram/sync", authMiddleware, async (req, res) => {
    try {
        const user = await ensureUserLinkCode(req.user.id);
        if (!user) return res.status(404).json({ success: false, message: "User not found" });

        if (user.telegramChatId) {
            return res.json({
                success: true,
                linked: true,
                telegramUsername: user.telegramUsername || ""
            });
        }

        const result = await syncTelegramUpdatesForUser(user._id, user.telegramLinkCode);
        res.json({
            success: true,
            linked: Boolean(result.linked),
            webhookActive: Boolean(result.webhookActive),
            telegramUsername: result.telegramUsername || ""
        });
    } catch (err) {
        console.error("Telegram sync error:", err?.message || err);
        res.status(500).json({ success: false, message: "Telegram sync failed" });
    }
});

/* Customer: unlink Telegram alerts */
router.post("/telegram/unlink", authMiddleware, async (req, res) => {
    try {
        await User.updateOne(
            { _id: req.user.id },
            { telegramChatId: "", telegramUsername: "", telegramLinkedAt: null }
        );
        res.json({ success: true });
    } catch (err) {
        console.error("Telegram unlink error:", err?.message || err);
        res.status(500).json({ success: false, message: "Failed to unlink Telegram" });
    }
});

/* Telegram Bot API webhook endpoint */
router.post("/telegram/webhook", async (req, res) => {
    try {
        const secret = String(process.env.TELEGRAM_WEBHOOK_SECRET || "").trim();
        if (secret) {
            const incoming = String(req.headers["x-telegram-bot-api-secret-token"] || "").trim();
            if (incoming !== secret) {
                return res.status(403).json({ ok: false });
            }
        }
        await handleTelegramWebhookUpdate(req.body);
        res.json({ ok: true });
    } catch (err) {
        console.error("Telegram webhook error:", err?.message || err);
        res.json({ ok: true });
    }
});

/* Admin: Telegram bot status & linked customer count */
router.get("/telegram/admin-status", authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const [botUsername, linkedCustomers] = await Promise.all([
            getBotUsername(),
            User.countDocuments({ telegramChatId: { $ne: "" } })
        ]);
        res.json({
            success: true,
            configured: isTelegramConfigured(),
            botUsername,
            linkedCustomers
        });
    } catch (err) {
        console.error("Admin Telegram status error:", err?.message || err);
        res.status(500).json({ success: false, message: "Failed to load Telegram status" });
    }
});

/* Admin: Send order status or payment reminder (In-App Bell + Telegram) */
router.post("/remind/:orderId", authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const order = await Order.findById(req.params.orderId)
            .populate("service")
            .populate("user", "name identifier telegramChatId")
            .lean();

        if (!order) {
            return res.status(404).json({ success: false, message: "Order not found" });
        }

        const isCardOrder = order.orderType === "marriage-card" || (!order.service && Boolean(order.cardOrderDetails?.cardTitle));
        const itemTitle = isCardOrder
            ? `${order.cardOrderDetails?.cardTitle || "Marriage Card"} (${order.cardOrderDetails?.quantity || 1} pcs)`
            : (order.service?.name || "Digital Seva Order");

        const customText = String(req.body?.message || "").trim();
        const isRejected = order.status === "rejected";
        const message = customText || buildOrderMessageText({
            customerName: order.user?.name,
            itemTitle,
            stage: order.timelineStage || "Order Placed",
            status: order.status,
            reason: order.reason
        });

        await emitOrderNotification({
            userId: order.user?._id || order.user,
            orderId: order._id,
            type: isRejected ? "order" : "reminder",
            title: isRejected ? `Order Rejected: ${itemTitle}` : `Order Update: ${itemTitle}`,
            message,
            stage: order.timelineStage || "Order Placed",
            extraLines: []
        });

        res.json({
            success: true,
            telegramSent: Boolean(order.user?.telegramChatId && isTelegramConfigured())
        });
    } catch (err) {
        console.error("Send reminder error:", err?.message || err);
        res.status(500).json({ success: false, message: "Failed to send reminder" });
    }
});

/* Admin: Broadcast announcement / reminder / new update to all customers (Bell SSE + Telegram) */
router.post("/broadcast", authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const title = String(req.body?.title || "").trim();
        const message = String(req.body?.message || "").trim();
        const type = ["reminder", "service", "card"].includes(req.body?.type) ? req.body.type : "reminder";

        if (!title || !message) {
            return res.status(400).json({ success: false, message: "Title and message are required" });
        }

        await emitBroadcastNotification({
            type,
            title,
            message,
            sendTelegram: true
        });

        res.json({ success: true });
    } catch (err) {
        console.error("Broadcast error:", err?.message || err);
        res.status(500).json({ success: false, message: "Failed to send broadcast" });
    }
});

module.exports = router;
