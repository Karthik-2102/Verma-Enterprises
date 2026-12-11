/* Security guard: anti-bot probe blocker, input checks, and sliding-window IP rate limiting */

const SUSPICIOUS_PATH_RE = /(\.php|\.asp|\.aspx|\.jsp|\.cgi|\.env|\.git|wp-admin|wp-login|wp-content|xmlrpc|phpmyadmin|adminer|shell\.|boaform|HNAP1)/i;
const BOT_UA_RE = /(sqlmap|nikto|nmap|masscan|zgrab|gobuster|dirbuster|wpscan|acunetix|nessus|scrapy|python-requests|aiohttp|libwww-perl|curl\/|wget\/)/i;

const rateBuckets = new Map();

setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of rateBuckets.entries()) {
        if (!entry || entry.resetAt <= now) rateBuckets.delete(key);
    }
}, 5 * 60 * 1000).unref?.();

function getClientIp(req) {
    const xff = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
    return xff || req.ip || req.socket?.remoteAddress || "unknown";
}

function blockScannerAndBots(req, res, next) {
    const pathUrl = String(req.originalUrl || req.url || "");
    if (SUSPICIOUS_PATH_RE.test(pathUrl)) {
        return res.status(403).json({ success: false, message: "Forbidden" });
    }

    if (pathUrl.startsWith("/api/notifications/telegram/webhook")) {
        return next();
    }

    const ua = String(req.headers["user-agent"] || "").trim();
    if (BOT_UA_RE.test(ua)) {
        return res.status(403).json({ success: false, message: "Automated requests blocked" });
    }

    if (["POST", "PUT", "DELETE"].includes(req.method) && !ua) {
        return res.status(403).json({ success: false, message: "Client header required" });
    }

    next();
}

function createRateLimiter({ windowMs = 60000, max = 120, keyPrefix = "api", message = "Too many requests, please wait." } = {}) {
    return (req, res, next) => {
        const ip = getClientIp(req);
        const key = `${keyPrefix}:${ip}`;
        const now = Date.now();
        let bucket = rateBuckets.get(key);

        if (!bucket || bucket.resetAt <= now) {
            bucket = { count: 0, resetAt: now + windowMs };
            rateBuckets.set(key, bucket);
        }

        bucket.count += 1;
        if (bucket.count > max) {
            const retrySec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
            res.setHeader("Retry-After", String(retrySec));
            return res.status(429).json({
                success: false,
                retryAfterSeconds: retrySec,
                message
            });
        }

        next();
    };
}

function isValidRegistrationName(name) {
    const clean = String(name || "").trim();
    if (clean.length < 2 || clean.length > 60) return false;
    if (/[<>]|https?:\/\/|\.(php|html|htm|js|asp|exe|sh)\b/i.test(clean)) return false;
    return /^[a-zA-Z\u0900-\u097F0-9 .,'-]+$/.test(clean);
}

function isValidContactIdentifier(identifier) {
    const clean = String(identifier || "").trim().toLowerCase();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean)) return true;
    const digits = clean.replace(/[\s()-]/g, "");
    return /^(\+?91)?[6-9]\d{9}$/.test(digits);
}

function hasBotHoneypot(body) {
    if (!body || typeof body !== "object") return false;
    return Boolean(
        String(body.website || "").trim() ||
        String(body.honeypot || "").trim() ||
        String(body.company_url || "").trim()
    );
}

module.exports = {
    blockScannerAndBots,
    createRateLimiter,
    isValidRegistrationName,
    isValidContactIdentifier,
    hasBotHoneypot
};
