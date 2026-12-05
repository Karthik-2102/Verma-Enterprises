const jwt = require("jsonwebtoken");
const User = require("../models/User");
const { isAllowedAdminIdentifier } = require("../utils/securityHelpers");

function extractToken(req) {
    const raw = req.headers?.authorization || "";
    return raw.startsWith("Bearer ") ? raw.slice(7).trim() : raw.trim();
}

/**
 * Strictly restricts route access to authenticated administrator/owner accounts.
 */
const adminMiddleware = async (req, res, next) => {
    const token = extractToken(req);

    if (!token) {
        return res.status(401).json({
            success: false,
            message: "Authentication required"
        });
    }

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const user = await User.findById(decoded.id).select("_id role name identifier").lean();

        if (!user || String(user.role).toLowerCase() !== "admin" || !isAllowedAdminIdentifier(user.identifier)) {
            return res.status(403).json({
                success: false,
                message: "Forbidden: Administrator access only"
            });
        }

        req.user = {
            id: String(user._id),
            role: user.role,
            name: user.name,
            identifier: user.identifier
        };

        next();
    } catch (err) {
        return res.status(403).json({
            success: false,
            message: "Invalid or expired admin token"
        });
    }
};

module.exports = adminMiddleware;
