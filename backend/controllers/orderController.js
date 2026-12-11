const Order              = require("../models/Order");
const MarriageCard       = require("../models/MarriageCard");
const Service            = require("../models/Service");
const jobQueue           = require("../utils/jobQueue");
const { buildInvoiceBuffer } = require("../utils/invoiceGenerator");
const { emitOrderNotification, buildOrderMessageText } = require("../utils/notificationHub");

function calculateCardOrderTotal(price, priceUnit, quantity) {
    const qty = Math.max(1, Number(quantity) || 1);
    const unitRate = Math.max(0, Number(price) || 0);
    if (priceUnit === "per 50 cards") return Math.round((unitRate / 50) * qty);
    if (priceUnit === "per 100 cards") return Math.round((unitRate / 100) * qty);
    return Math.round(unitRate * qty);
}

function resolveOrderTotal(order) {
    const isCardOrder = order?.orderType === "marriage-card" || (!order?.service && Boolean(order?.cardOrderDetails?.cardTitle));
    if (isCardOrder) return Math.max(0, Number(order?.cardOrderDetails?.totalPrice) || 0);
    const svc = order?.service || {};
    const fallback = (Number(svc.applicationCharge || svc.basePrice || 0) + Number(svc.serviceCharge || 0));
    return Math.max(0, Number(svc.finalPrice ?? fallback) || 0);
}

// Create standard service order (POST /api/orders/create)
async function createOrder(req, res) {
    try {
        const { serviceId } = req.body;

        if (!serviceId) {
            return res.status(400).json({ success: false, message: "Service ID required" });
        }

        const fileURLs = (req.files || []).map(f => f.path);

        const order = await Order.create({
            user:            req.user.id,
            orderType:       "service",
            service:         serviceId,
            files:           fileURLs,
            status:          "pending",
            timelineStage:   "Order Placed",
            timelineHistory: [{ stage: "Order Placed", updatedAt: new Date() }]
        });

        Service.findById(serviceId).select("name finalPrice").lean().then(svc => {
            const label = svc?.name || "Service Application";
            emitOrderNotification({
                userId: req.user.id,
                orderId: order._id,
                type: "order",
                title: `Order Placed: ${label}`,
                message: `Your application for ${label} has been received and queued for verification.`,
                stage: "Order Placed"
            });
        }).catch(() => {});

        res.json({ success: true, order });

    } catch (err) {
        console.error("Create order error:", err.message || err);
        res.status(500).json({ success: false, message: "Server error" });
    }
}

// Create direct marriage card order with stock reservation (POST /api/orders/create-card)
async function createCardOrder(req, res) {
    try {
        const { cardId, quantity, printNotes } = req.body;
        const qty = parseInt(quantity, 10) || 0;

        if (!cardId) {
            return res.status(400).json({ success: false, message: "Card ID is required" });
        }

        const existing = await MarriageCard.findById(cardId).lean();
        if (!existing || !existing.isActive) {
            return res.status(404).json({ success: false, message: "Marriage card is unavailable" });
        }

        const minQty = Math.max(100, Number(existing.minOrderQty) || 100);
        if (qty < minQty) {
            return res.status(400).json({
                success: false,
                message: `Minimum order quantity is ${minQty} cards`
            });
        }

        const updatedCard = await MarriageCard.findOneAndUpdate(
            { _id: cardId, isActive: true, stock: { $gte: qty } },
            { $inc: { stock: -qty } },
            { new: true }
        );

        if (!updatedCard) {
            return res.status(400).json({
                success: false,
                message: existing.stock > 0
                    ? `Only ${existing.stock} card(s) left in stock`
                    : "This card is currently out of stock"
            });
        }

        const totalPrice = calculateCardOrderTotal(updatedCard.price, updatedCard.priceUnit, qty);
        const fileURLs = (req.files || []).map(f => f.path);

        const order = await Order.create({
            user: req.user.id,
            orderType: "marriage-card",
            card: updatedCard._id,
            cardOrderDetails: {
                cardTitle:   updatedCard.title,
                cardCode:    updatedCard.code,
                actualSize:  updatedCard.actualSize,
                paperFinish: updatedCard.paperFinish,
                imageUrl:    updatedCard.imageUrl,
                quantity:    qty,
                unitPrice:   updatedCard.price,
                priceUnit:   updatedCard.priceUnit,
                totalPrice,
                printNotes:  String(printNotes || "").trim()
            },
            files: fileURLs,
            status: "pending",
            timelineStage: "Order Placed",
            timelineHistory: [{ stage: "Order Placed", updatedAt: new Date() }]
        });

        emitOrderNotification({
            userId: req.user.id,
            orderId: order._id,
            type: "order",
            title: `Card Order Placed: ${updatedCard.title}`,
            message: `Your order for ${qty} pcs (${updatedCard.actualSize}) has been placed. Total: Rs. ${totalPrice.toLocaleString("en-IN")}.`,
            stage: "Order Placed"
        });

        res.json({
            success: true,
            order,
            remainingStock: updatedCard.stock
        });
    } catch (err) {
        console.error("Create card order error:", err?.message || err);
        res.status(500).json({ success: false, message: "Failed to place card order" });
    }
}

/* GET USER ORDERS - GET /api/orders/my-orders */
async function getUserOrders(req, res) {
    try {
        const orders = await Order.find({ user: req.user.id })
            .populate("service")
            .populate("user", "name identifier")
            .sort({ createdAt: -1 })
            .lean();

        res.json({ success: true, orders });

    } catch (err) {
        console.error("Get user orders error:", err);
        res.status(500).json({ success: false, message: "Server error" });
    }
}

/* GET ALL ORDERS — ADMIN - GET /api/orders/ */
async function getAllOrders(req, res) {
    try {
        const orders = await Order.find()
            .populate("service")
            .populate("user", "name identifier")
            .sort({ createdAt: -1 })
            .lean();

        res.json({ success: true, orders });

    } catch (err) {
        console.error("Get all orders error:", err);
        res.status(500).json({ success: false, message: "Server error" });
    }
}

/* UPDATE ORDER STATUS — ADMIN - PUT /api/orders/update/:id */
async function updateOrderStatus(req, res) {
    try {
        const { status, reason } = req.body;
        const prev = await Order.findById(req.params.id).lean();
        if (!prev) {
            return res.status(404).json({ success: false, message: "Order not found" });
        }

        const updateData = { status };
        if (reason) updateData.reason = reason;

        if (status === "completed") {
            updateData.timelineStage = "Completed";
            updateData.$push = {
                timelineHistory: { stage: "Completed", updatedAt: new Date() }
            };
        }

        const order = await Order.findByIdAndUpdate(
            req.params.id,
            updateData,
            { new: true }
        ).populate("service").populate("user", "name identifier telegramChatId");

        if (
            prev.status === "pending" &&
            status === "rejected" &&
            prev.orderType === "marriage-card" &&
            prev.card &&
            prev.cardOrderDetails?.quantity > 0
        ) {
            await MarriageCard.updateOne(
                { _id: prev.card },
                { $inc: { stock: prev.cardOrderDetails.quantity } }
            ).catch(() => {});
        }

        const isCardOrder = order?.orderType === "marriage-card" || (!order?.service && Boolean(order?.cardOrderDetails?.cardTitle));
        const itemTitle = isCardOrder
            ? `${order.cardOrderDetails?.cardTitle || "Marriage Card"} (${order.cardOrderDetails?.quantity || 1} pcs)`
            : (order?.service?.name || "Service Order");

        if (status === "completed") {
            emitOrderNotification({
                userId: order.user,
                orderId: order._id,
                type: "order",
                title: `Order Completed: ${itemTitle}`,
                message: buildOrderMessageText({
                    customerName: order.user?.name,
                    itemTitle,
                    stage: "Completed",
                    status: "completed"
                }),
                stage: "Completed"
            });
        } else if (status === "rejected") {
            emitOrderNotification({
                userId: order.user,
                orderId: order._id,
                type: "order",
                title: `Order Rejected: ${itemTitle}`,
                message: buildOrderMessageText({
                    customerName: order.user?.name,
                    itemTitle,
                    status: "rejected",
                    reason: reason || order.reason
                }),
                stage: order.timelineStage || "Order Placed"
            });
        }

        res.json({ success: true, order });

    } catch (err) {
        console.error("Update status error:", err);
        res.status(500).json({ success: false, message: "Server error" });
    }
}

/* UPLOAD FINAL WORK — ADMIN - POST /api/orders/upload-work/:id */
async function uploadFinalWork(req, res) {
    try {
        const incoming = Array.isArray(req.files) && req.files.length
            ? req.files
            : (req.file ? [req.file] : []);

        if (!incoming.length) {
            return res.status(400).json({ success: false, message: "No file uploaded" });
        }

        const uploadedUrls = incoming.map(f => f.path).filter(Boolean);

        const order = await Order.findByIdAndUpdate(
            req.params.id,
            {
                $set: { finalWorkFile: uploadedUrls[0] },
                $push: { finalWorkFiles: { $each: uploadedUrls } }
            },
            { new: true }
        ).populate("service").populate("user", "name identifier telegramChatId");

        if (!order) {
            return res.status(404).json({ success: false, message: "Order not found" });
        }

        const isCardOrder = order.orderType === "marriage-card" || (!order.service && Boolean(order.cardOrderDetails?.cardTitle));
        const itemTitle = isCardOrder
            ? `${order.cardOrderDetails?.cardTitle || "Marriage Card"}`
            : (order.service?.name || "Service Order");

        emitOrderNotification({
            userId: order.user,
            orderId: order._id,
            type: "order",
            title: `Document Ready: ${itemTitle}`,
            message: `${uploadedUrls.length} final file(s) uploaded for ${itemTitle}. Open My Applications to download.`,
            stage: order.timelineStage || "Completed"
        });

        res.json({ success: true, order });

    } catch (err) {
        console.error("Upload work error:", err?.message || err);
        res.status(500).json({ success: false, message: "Server error" });
    }
}

/* INVOICE GENERATION (Direct Stream + Queued) */
async function downloadInvoice(req, res) {
    try {
        const order = await Order.findById(req.params.id)
            .populate("service")
            .populate("user", "name identifier");

        if (!order) {
            return res.status(404).json({ success: false, message: "Order not found" });
        }

        const ownerId = String(order.user?._id || order.user || "");
        if (ownerId !== String(req.user.id) && req.user.role !== "admin") {
            return res.status(403).json({ success: false, message: "Forbidden: Access denied" });
        }

        if (order.status !== "completed") {
            return res.status(400).json({
                success: false,
                message: "Invoice only available for completed orders"
            });
        }

        const { buffer, filename } = await buildInvoiceBuffer(order);
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        res.send(buffer);

    } catch (err) {
        console.error("Invoice error:", err);
        res.status(500).json({ success: false, message: "Invoice generation failed" });
    }
}

/* Queue slow invoice PDF rendering in background */
async function queueInvoice(req, res) {
    try {
        const order = await Order.findById(req.params.id).select("user status").lean();
        if (!order) {
            return res.status(404).json({ success: false, message: "Order not found" });
        }
        if (String(order.user) !== String(req.user.id) && req.user.role !== "admin") {
            return res.status(403).json({ success: false, message: "Forbidden" });
        }
        if (order.status !== "completed") {
            return res.status(400).json({
                success: false,
                message: "Invoice only available for completed orders"
            });
        }

        const job = await jobQueue.enqueue(
            "generate-invoice",
            { orderId: req.params.id },
            { ownerId: req.user.id }
        );

        res.status(202).json({
            success: true,
            queued: true,
            jobId: job.jobId,
            status: job.status
        });
    } catch (err) {
        console.error("Queue invoice error:", err);
        res.status(500).json({ success: false, message: "Failed to queue invoice" });
    }
}

/* Queue slow CSV orders export for admin */
async function queueOrdersExport(req, res) {
    try {
        const { status = "all", search = "" } = req.body || {};
        const job = await jobQueue.enqueue(
            "export-orders-csv",
            { statusFilter: status, searchFilter: search },
            { ownerId: req.user.id }
        );

        res.status(202).json({
            success: true,
            queued: true,
            jobId: job.jobId,
            status: job.status
        });
    } catch (err) {
        console.error("Queue export error:", err);
        res.status(500).json({ success: false, message: "Failed to queue export" });
    }
}

/* PUBLIC STATS — NO AUTH REQUIRED - GET /api/orders/stats */
async function getPublicStats(req, res) {
    try {
        const [total, completed, pending, rejected] = await Promise.all([
            Order.countDocuments(),
            Order.countDocuments({ status: "completed" }),
            Order.countDocuments({ status: "pending" }),
            Order.countDocuments({ status: "rejected" })
        ]);

        res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
        res.json({
            success: true,
            stats: { total, completed, pending, rejected }
        });

    } catch (err) {
        console.error("getPublicStats error:", err);
        res.status(500).json({ success: false, message: "Server error" });
    }
}

/* UPDATE ORDER PAYMENT — ADMIN - PUT /api/orders/payment/:id */
async function updateOrderPayment(req, res) {
    try {
        const { paymentStatus, paidAmount } = req.body || {};
        const allowed = ["unpaid", "advance", "paid"];
        if (!allowed.includes(paymentStatus)) {
            return res.status(400).json({ success: false, message: "Invalid payment status" });
        }

        const existing = await Order.findById(req.params.id).populate("service").lean();
        if (!existing) {
            return res.status(404).json({ success: false, message: "Order not found" });
        }
        if (existing.status === "rejected") {
            return res.status(400).json({ success: false, message: "Rejected orders have no payment or invoice charges" });
        }

        const total = resolveOrderTotal(existing);
        let finalPaid = Math.max(0, Number(paidAmount) || 0);

        if (paymentStatus === "unpaid") {
            finalPaid = 0;
        } else if (paymentStatus === "paid") {
            finalPaid = total > 0 ? total : finalPaid;
        } else if (total > 0) {
            finalPaid = Math.min(finalPaid, total);
        }

        const order = await Order.findByIdAndUpdate(
            req.params.id,
            {
                paymentStatus,
                paidAmount: finalPaid,
                paymentUpdatedAt: new Date()
            },
            { new: true }
        ).populate("service").populate("user", "name identifier telegramChatId");

        const isCardOrder = order?.orderType === "marriage-card" || (!order?.service && Boolean(order?.cardOrderDetails?.cardTitle));
        const itemTitle = isCardOrder
            ? `${order.cardOrderDetails?.cardTitle || "Marriage Card"}`
            : (order?.service?.name || "Service Order");
        const due = paymentStatus === "paid" ? 0 : Math.max(0, total - finalPaid);
        const payMsg = paymentStatus === "paid"
            ? `Full payment of Rs. ${finalPaid.toLocaleString("en-IN")} received for ${itemTitle}.`
            : paymentStatus === "advance"
                ? `Advance of Rs. ${finalPaid.toLocaleString("en-IN")} received for ${itemTitle}. Remaining due: Rs. ${due.toLocaleString("en-IN")}.`
                : `Payment status set to Unpaid (Due: Rs. ${total.toLocaleString("en-IN")}) for ${itemTitle}.`;

        emitOrderNotification({
            userId: order.user,
            orderId: order._id,
            type: "payment",
            title: `Payment Updated: ${itemTitle}`,
            message: payMsg,
            stage: order.timelineStage || "Order Placed"
        });

        res.json({ success: true, order });
    } catch (err) {
        console.error("Update payment error:", err);
        res.status(500).json({ success: false, message: "Server error" });
    }
}

/* ARCHIVE / UNARCHIVE ORDER — ADMIN - PUT /api/orders/archive/:id */
async function toggleOrderArchive(req, res) {
    try {
        const archived = Boolean(req.body?.archived);
        const existing = await Order.findById(req.params.id).select("status").lean();
        if (!existing) {
            return res.status(404).json({ success: false, message: "Order not found" });
        }
        if (archived && existing.status === "pending") {
            return res.status(400).json({ success: false, message: "Complete or reject pending orders before archiving" });
        }

        const order = await Order.findByIdAndUpdate(
            req.params.id,
            { archived, archivedAt: archived ? new Date() : null },
            { new: true }
        ).populate("service").populate("user", "name identifier");

        res.json({ success: true, order });
    } catch (err) {
        console.error("Archive order error:", err);
        res.status(500).json({ success: false, message: "Server error" });
    }
}

/* BULK ARCHIVE COMPLETED ORDERS — ADMIN - PUT /api/orders/archive-completed */
async function archiveOldCompleted(req, res) {
    try {
        const rawDays = Number(req.body?.olderThanDays);
        const days = Number.isFinite(rawDays) && rawDays >= 0 ? rawDays : 30;
        const filter = { status: "completed", archived: { $ne: true } };
        if (days > 0) {
            filter.updatedAt = { $lte: new Date(Date.now() - days * 86400000) };
        }

        const result = await Order.updateMany(filter, {
            $set: { archived: true, archivedAt: new Date() }
        });

        res.json({
            success: true,
            modifiedCount: result?.modifiedCount ?? result?.nModified ?? 0
        });
    } catch (err) {
        console.error("Bulk archive error:", err);
        res.status(500).json({ success: false, message: "Server error" });
    }
}

module.exports = {
    createOrder,
    createCardOrder,
    getUserOrders,
    getAllOrders,
    updateOrderStatus,
    updateOrderPayment,
    toggleOrderArchive,
    archiveOldCompleted,
    downloadInvoice,
    queueInvoice,
    queueOrdersExport,
    uploadFinalWork,
    getPublicStats
};
