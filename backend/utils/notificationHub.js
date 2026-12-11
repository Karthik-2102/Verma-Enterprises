const Notification = require("../models/Notification");
const { notifyUserTelegram, broadcastTelegram } = require("./telegramNotifier");

const sseClients = new Map();

function subscribeSseClient(userId, res) {
    const key = String(userId || "");
    if (!key) return;
    if (!sseClients.has(key)) sseClients.set(key, new Set());
    sseClients.get(key).add(res);
}

function unsubscribeSseClient(userId, res) {
    const key = String(userId || "");
    const set = sseClients.get(key);
    if (!set) return;
    set.delete(res);
    if (!set.size) sseClients.delete(key);
}

function writeSseEvent(res, eventName, payload) {
    try {
        res.write(`event: ${eventName}\n`);
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
    } catch {
        // Ignore broken pipes; cleanup runs on close
    }
}

function pushSseToUser(userId, eventName, payload) {
    const set = sseClients.get(String(userId || ""));
    if (!set || !set.size) return;
    for (const res of set) {
        writeSseEvent(res, eventName, payload);
    }
}

function broadcastSse(eventName, payload) {
    for (const set of sseClients.values()) {
        for (const res of set) {
            writeSseEvent(res, eventName, payload);
        }
    }
}

function serializeNotification(doc, viewerUserId) {
    const uid = String(viewerUserId || "");
    const readArr = Array.isArray(doc.readBy) ? doc.readBy.map(x => String(x)) : [];
    return {
        _id: String(doc._id),
        type: doc.type || "order",
        title: doc.title || "Notification",
        message: doc.message || "",
        stage: doc.stage || "",
        orderId: doc.orderId ? String(doc.orderId) : null,
        isBroadcast: Boolean(doc.isBroadcast),
        isRead: uid ? readArr.includes(uid) : false,
        createdAt: doc.createdAt || new Date().toISOString()
    };
}

async function emitOrderNotification({
    userId,
    orderId = null,
    type = "order",
    title,
    message,
    stage = "",
    extraLines = []
}) {
    const uid = String(userId?._id || userId || "");
    if (!uid || !title || !message) return null;

    let doc = null;
    try {
        doc = await Notification.create({
            user: uid,
            isBroadcast: false,
            type,
            title,
            message,
            stage,
            orderId: orderId || null
        });
        pushSseToUser(uid, "notification", serializeNotification(doc, uid));
    } catch (err) {
        console.error("emitOrderNotification DB error:", err?.message || err);
    }

    notifyUserTelegram(userId, title, message, extraLines).catch(() => {});
    return doc;
}

async function emitBroadcastNotification({
    type = "service",
    title,
    message,
    stage = "",
    extraLines = [],
    sendTelegram = true
}) {
    if (!title || !message) return null;

    let doc = null;
    try {
        doc = await Notification.create({
            user: null,
            isBroadcast: true,
            type,
            title,
            message,
            stage
        });
        broadcastSse("notification", serializeNotification(doc, ""));
    } catch (err) {
        console.error("emitBroadcastNotification DB error:", err?.message || err);
    }

    if (sendTelegram) {
        broadcastTelegram(title, message, extraLines).catch(() => {});
    }
    return doc;
}

function getIstGreeting() {
    let hour = new Date().getHours();
    try {
        const istHour = Number(new Intl.DateTimeFormat("en-US", {
            hour: "numeric",
            hour12: false,
            timeZone: "Asia/Kolkata"
        }).format(new Date()));
        if (Number.isFinite(istHour)) hour = istHour % 24;
    } catch {}

    if (hour >= 4 && hour < 12) return "Good Morning";
    if (hour >= 12 && hour < 17) return "Good Afternoon";
    if (hour >= 17 && hour < 22) return "Good Evening";
    return "Hello";
}

function buildOrderMessageText({ customerName = "Customer", itemTitle = "your order", stage = "Order Placed", status = "pending", reason = "" } = {}) {
    const greeting = getIstGreeting();
    const cleanName = String(customerName || "Customer").trim();
    const cleanTitle = String(itemTitle || "your order").trim();
    const cleanStage = String(stage || "Order Placed").trim();
    const visitNote = "Thank you for choosing Verma Enterprises. Please visit us again for any digital services or printing needs!";

    if (status === "rejected") {
        const cleanReason = String(reason || "Please review your submitted details and contact us.").trim();
        return `${greeting} ${cleanName}, your order for ${cleanTitle} has been rejected. Reason: ${cleanReason}. ${visitNote}`;
    }

    if (status === "completed" || cleanStage === "Completed") {
        return `${greeting} ${cleanName}, your order for ${cleanTitle} is now completed! You can download your documents from My Applications. ${visitNote}`;
    }

    const stageMessages = {
        "Order Placed": `${greeting} ${cleanName}, we have received your order for ${cleanTitle} and queued it for review.`,
        "Documents Verified": `${greeting} ${cleanName}, your documents for ${cleanTitle} have been verified and approved.`,
        "Processing": `${greeting} ${cleanName}, your order for ${cleanTitle} is currently under active processing.`,
        "Design Proof": `${greeting} ${cleanName}, the design proof for ${cleanTitle} is ready for your review.`,
        "Printing": `${greeting} ${cleanName}, your Shaadi cards for ${cleanTitle} are currently being printed.`,
        "Ready for Delivery": `${greeting} ${cleanName}, your order for ${cleanTitle} is ready for delivery / pickup at Verma Enterprises.`
    };

    return stageMessages[cleanStage] || `${greeting} ${cleanName}, your order for ${cleanTitle} has moved to "${cleanStage}".`;
}

module.exports = {
    subscribeSseClient,
    unsubscribeSseClient,
    writeSseEvent,
    serializeNotification,
    emitOrderNotification,
    emitBroadcastNotification,
    getIstGreeting,
    buildOrderMessageText
};
