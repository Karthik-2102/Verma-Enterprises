const express = require("express");
const router = express.Router();

const { upload } = require("../middleware/uploadMiddleware");
const authMiddleware = require("../middleware/authMiddleware");
const adminMiddleware = require("../middleware/adminMiddleware");

const {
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
} = require("../controllers/orderController");

const Order = require("../models/Order");
const { emitOrderNotification, buildOrderMessageText } = require("../utils/notificationHub");

/* PUBLIC STATS — no auth required - Used by landing page hero counters. - Must be declared BEFORE the "/:id" style routes so - Express does not mistake "stats" for an order ID. */
router.get("/stats", getPublicStats);

/* Order Creation (up to 25 documents per application) */
router.post(
    "/create",
    authMiddleware,
    upload.array("documents", 25),
    createOrder
);

/* Direct Marriage Card Order (with optional reference files) */
router.post(
    "/create-card",
    authMiddleware,
    upload.array("documents", 10),
    createCardOrder
);

/* User Order List */
router.get(
    "/my-orders",
    authMiddleware,
    getUserOrders
);

/* Admin: All Orders */
router.get(
    "/",
    authMiddleware,
    adminMiddleware,
    getAllOrders
);

/* Admin: Update Order Status */
router.put(
    "/update/:id",
    authMiddleware,
    adminMiddleware,
    updateOrderStatus
);

/* Admin: Update Order Payment Status & Advance Amount */
router.put(
    "/payment/:id",
    authMiddleware,
    adminMiddleware,
    updateOrderPayment
);

/* Admin: Bulk Archive Old Completed Orders */
router.put(
    "/archive-completed",
    authMiddleware,
    adminMiddleware,
    archiveOldCompleted
);

/* Admin: Archive or Restore Individual Order */
router.put(
    "/archive/:id",
    authMiddleware,
    adminMiddleware,
    toggleOrderArchive
);

/* Invoice Download — Authenticated Users */
router.get(
    "/invoice/:id",
    authMiddleware,
    downloadInvoice
);

/* Invoice Queue — Async Background PDF Generation */
router.post(
    "/invoice/:id/queue",
    authMiddleware,
    queueInvoice
);

/* Admin: Export Orders CSV via Background Queue */
router.post(
    "/export/queue",
    authMiddleware,
    adminMiddleware,
    queueOrdersExport
);

/* Admin: Upload Final Work (up to 25 files) */
router.post(
    "/upload-work/:id",
    authMiddleware,
    adminMiddleware,
    upload.array("workFile", 25),
    uploadFinalWork
);

/* Admin: Update Order Timeline Stage */
router.put(
    "/timeline/:id",
    authMiddleware,
    adminMiddleware,
    async (req, res) => {
        try {
            const { timelineStage } = req.body;
            const existingOrder = await Order.findById(req.params.id)
                .select("orderType service cardOrderDetails")
                .lean();

            if (!existingOrder) {
                return res.status(404).json({
                    success: false,
                    message: "Order not found"
                });
            }

            const isCardOrder = existingOrder.orderType === "marriage-card" ||
                (!existingOrder.service && Boolean(existingOrder.cardOrderDetails?.cardTitle));
            const validStages = isCardOrder ? Order.CARD_TIMELINE_STAGES : Order.TIMELINE_STAGES;

            if (!validStages.includes(timelineStage)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid timeline stage"
                });
            }

            const order = await Order.findByIdAndUpdate(
                req.params.id,
                {
                    timelineStage,
                    $push: {
                        timelineHistory: {
                            stage: timelineStage,
                            updatedAt: new Date()
                        }
                    }
                },
                { new: true }
            ).populate("service").populate("user", "name identifier telegramChatId");

            if (!order) {
                return res.status(404).json({
                    success: false,
                    message: "Order not found"
                });
            }

            const isUpdatedCard = order.orderType === "marriage-card" || (!order.service && Boolean(order.cardOrderDetails?.cardTitle));
            const itemTitle = isUpdatedCard
                ? `${order.cardOrderDetails?.cardTitle || "Marriage Card"} (${order.cardOrderDetails?.quantity || 1} pcs)`
                : (order.service?.name || "Service Order");

            emitOrderNotification({
                userId: order.user,
                orderId: order._id,
                type: "order",
                title: `Stage Update: ${timelineStage}`,
                message: buildOrderMessageText({
                    customerName: order.user?.name,
                    itemTitle,
                    stage: timelineStage,
                    status: order.status
                }),
                stage: timelineStage
            });

            res.json({ success: true, order });

        } catch (err) {
            console.error("Timeline update error:", err);
            res.status(500).json({ success: false, message: "Server error" });
        }
    }
);

module.exports = router;