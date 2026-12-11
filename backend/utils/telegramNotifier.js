const User = require("../models/User");

const PORTAL_URL = process.env.PUBLIC_SITE_URL || "https://vermaenterprises.vercel.app/";
let cachedBotUsername = "";

function getBotToken() {
    return String(process.env.TELEGRAM_BOT_TOKEN || "").trim();
}

function isTelegramConfigured() {
    return Boolean(getBotToken());
}

function escTg(val) {
    return String(val ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

async function callTelegramApi(method, payload = null) {
    const token = getBotToken();
    if (!token) return null;

    const url = `https://api.telegram.org/bot${token}/${method}`;
    const opts = payload
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
        }
        : { method: "GET" };

    const res = await fetch(url, opts);
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
        const desc = data?.description || `HTTP ${res.status}`;
        throw new Error(`Telegram ${method} failed: ${desc}`);
    }
    return data.result;
}

async function getBotUsername() {
    const envName = String(process.env.TELEGRAM_BOT_USERNAME || "").replace(/^@/, "").trim();
    if (envName) return envName;
    if (cachedBotUsername) return cachedBotUsername;
    if (!isTelegramConfigured()) return "";

    try {
        const me = await callTelegramApi("getMe");
        if (me?.username) cachedBotUsername = String(me.username).trim();
    } catch (err) {
        console.error("Telegram getMe error:", err?.message || err);
    }
    return cachedBotUsername;
}

function formatTelegramAlert(title, message, extraLines = []) {
    const lines = [
        `<b>Verma Enterprises</b>`,
        `<b>${escTg(title)}</b>`,
        escTg(message)
    ];
    for (const line of extraLines) {
        if (line) lines.push(escTg(line));
    }
    lines.push(`\nPortal: ${PORTAL_URL}`);
    lines.push(`Help: +91 95468 53220`);
    return lines.join("\n");
}

async function sendTelegramMessage(chatId, text) {
    if (!isTelegramConfigured() || !chatId) return false;
    try {
        await callTelegramApi("sendMessage", {
            chat_id: String(chatId),
            text,
            parse_mode: "HTML",
            disable_web_page_preview: true
        });
        return true;
    } catch (err) {
        console.error(`Telegram send error (${chatId}):`, err?.message || err);
        return false;
    }
}

async function notifyUserTelegram(userIdOrDoc, title, message, extraLines = []) {
    if (!isTelegramConfigured() || !userIdOrDoc) return false;
    try {
        let userDoc = userIdOrDoc;
        if (typeof userIdOrDoc === "string" || !userIdOrDoc.telegramChatId) {
            const uid = userIdOrDoc?._id || userIdOrDoc;
            userDoc = await User.findById(uid).select("name telegramChatId").lean();
        }
        if (!userDoc?.telegramChatId) return false;
        const body = formatTelegramAlert(title, message, extraLines);
        return await sendTelegramMessage(userDoc.telegramChatId, body);
    } catch (err) {
        console.error("notifyUserTelegram error:", err?.message || err);
        return false;
    }
}

async function broadcastTelegram(title, message, extraLines = []) {
    if (!isTelegramConfigured()) return { sent: 0 };
    const body = formatTelegramAlert(title, message, extraLines);
    const chatIds = new Set();

    const channelId = String(process.env.TELEGRAM_CHANNEL_ID || "").trim();
    if (channelId) chatIds.add(channelId);

    try {
        const users = await User.find({ telegramChatId: { $ne: "" } })
            .select("telegramChatId")
            .lean();
        for (const u of users) {
            if (u.telegramChatId) chatIds.add(String(u.telegramChatId));
        }
    } catch (err) {
        console.error("Broadcast user query error:", err?.message || err);
    }

    let sent = 0;
    const list = Array.from(chatIds);
    for (let i = 0; i < list.length; i += 10) {
        const batch = list.slice(i, i + 10);
        const results = await Promise.all(batch.map(id => sendTelegramMessage(id, body)));
        sent += results.filter(Boolean).length;
    }
    return { sent };
}

async function linkTelegramChatByCode(code, chatId, username = "") {
    const cleanCode = String(code || "").trim();
    const cleanChat = String(chatId || "").trim();
    if (!cleanCode || !cleanChat) return null;

    const user = await User.findOneAndUpdate(
        { telegramLinkCode: cleanCode },
        {
            telegramChatId: cleanChat,
            telegramUsername: String(username || "").trim(),
            telegramLinkedAt: new Date()
        },
        { new: true }
    ).select("_id name telegramChatId telegramUsername");

    if (user) {
        await sendTelegramMessage(
            cleanChat,
            `<b>Telegram Alerts Connected!</b>\nHi ${escTg(user.name)}, your Verma Enterprises account is now linked.\nYou will receive live order updates, new services, and reminders here.`
        );
    }
    return user;
}

async function syncTelegramUpdatesForUser(userId, linkCode) {
    if (!isTelegramConfigured() || !linkCode) return { linked: false };
    try {
        const updates = await callTelegramApi("getUpdates?limit=40&allowed_updates=%5B%22message%22%5D");
        if (!Array.isArray(updates)) return { linked: false };

        for (let i = updates.length - 1; i >= 0; i--) {
            const msg = updates[i]?.message;
            const text = String(msg?.text || "").trim();
            const chatId = msg?.chat?.id ? String(msg.chat.id) : "";
            if (!text || !chatId) continue;

            if (text.startsWith("/start")) {
                const parts = text.split(/\s+/);
                const payloadCode = (parts[1] || "").trim();
                if (payloadCode === linkCode) {
                    const user = await linkTelegramChatByCode(linkCode, chatId, msg.from?.username || "");
                    if (user && String(user._id) === String(userId)) {
                        return {
                            linked: true,
                            telegramUsername: user.telegramUsername || ""
                        };
                    }
                }
            }
        }
    } catch (err) {
        const msg = err?.message || "";
        console.error("Telegram sync getUpdates error:", msg || err);
        if (/webhook/i.test(msg)) {
            return { linked: false, webhookActive: true };
        }
    }
    return { linked: false };
}

async function handleTelegramWebhookUpdate(update) {
    const msg = update?.message;
    if (!msg || !msg.chat?.id) return { handled: false };

    const chatId = String(msg.chat.id);
    const text = String(msg.text || "").trim();
    const username = msg.from?.username || "";

    if (text.startsWith("/start")) {
        const parts = text.split(/\s+/);
        const code = (parts[1] || "").trim();
        if (code) {
            const linkedUser = await linkTelegramChatByCode(code, chatId, username);
            if (linkedUser) return { handled: true, linked: true };
            await sendTelegramMessage(
                chatId,
                "This link code expired or was not recognized. Please click Connect Telegram again on the Verma Enterprises website."
            );
            return { handled: true, linked: false };
        }
        await sendTelegramMessage(
            chatId,
            `<b>Welcome to Verma Enterprises Bot!</b>\nLog in on ${PORTAL_URL}, open the Notification Bell menu, and click <b>Connect Telegram Alerts</b> to link your account.`
        );
        return { handled: true };
    }

    if (text === "/help") {
        await sendTelegramMessage(
            chatId,
            `<b>Verma Enterprises Support</b>\n• Live tracking & services: ${PORTAL_URL}\n• Phone / WhatsApp: +91 95468 53220\n• Email: vermaenterprises220@gmail.com`
        );
        return { handled: true };
    }

    return { handled: false };
}

module.exports = {
    isTelegramConfigured,
    getBotUsername,
    sendTelegramMessage,
    notifyUserTelegram,
    broadcastTelegram,
    syncTelegramUpdatesForUser,
    handleTelegramWebhookUpdate
};
