const jobQueue = require("./jobQueue");
const Order = require("../models/Order");
const { buildInvoiceBuffer } = require("./invoiceGenerator");
const { Resend } = require("resend");

function initQueueHandlers() {
    // Email and OTP dispatch with automatic retry backoff
    jobQueue.register("send-email", async ({ to, subject, html }, { updateProgress }) => {
        await updateProgress(40);
        const resend = new Resend(process.env.RESEND_API_KEY);
        const resp = await resend.emails.send({
            from: "Verma Enterprises <onboarding@resend.dev>",
            to,
            subject,
            html
        });
        await updateProgress(95);
        return { emailId: resp?.data?.id || "sent" };
    });

    /* 3. Slow PDF Invoice Generation Queue */
    jobQueue.register("generate-invoice", async ({ orderId }, { updateProgress, setArtifact }) => {
        await updateProgress(30);
        const order = await Order.findById(orderId)
            .populate("service")
            .populate("user", "name identifier");

        if (!order) throw new Error("Order not found");
        if (order.status !== "completed") throw new Error("Invoice only available for completed orders");

        await updateProgress(65);
        const { buffer, filename, invoiceNo } = await buildInvoiceBuffer(order);

        setArtifact({
            buffer,
            filename,
            contentType: "application/pdf"
        });

        return { filename, invoiceNo, size: buffer.length };
    });

    /* 4. Slow CSV Order & Revenue Export Queue */
    jobQueue.register("export-orders-csv", async ({ statusFilter, searchFilter }, { updateProgress, setArtifact }) => {
        await updateProgress(30);
        const query = {};
        if (statusFilter && statusFilter !== "all") query.status = statusFilter;

        const orders = await Order.find(query)
            .populate("service")
            .populate("user", "name identifier")
            .sort({ createdAt: -1 })
            .lean();

        await updateProgress(70);

        const q = (searchFilter || "").trim().toLowerCase();
        const filtered = q
            ? orders.filter(o =>
                `${o.user?.name || ""} ${o.user?.identifier || ""} ${o.service?.name || o.cardOrderDetails?.cardTitle || ""} ${o.status || ""}`
                    .toLowerCase()
                    .includes(q)
            )
            : orders;

        const escapeCsv = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
        const rows = [
            ["Order ID", "Customer", "Contact", "Service / Card", "Category / Size", "Total (INR)", "Status", "Timeline Stage", "Created At"].join(",")
        ];

        for (const o of filtered) {
            const itemTitle = o.service?.name || (o.cardOrderDetails?.cardTitle ? `${o.cardOrderDetails.cardTitle} (${o.cardOrderDetails.quantity} pcs)` : "Service");
            const itemCat = o.service?.category || (o.cardOrderDetails?.actualSize ? `Card · ${o.cardOrderDetails.actualSize}` : "");
            const itemTotal = o.service?.finalPrice || o.service?.basePrice || o.cardOrderDetails?.totalPrice || 0;
            rows.push([
                escapeCsv(o._id),
                escapeCsv(o.user?.name || "Customer"),
                escapeCsv(o.user?.identifier || ""),
                escapeCsv(itemTitle),
                escapeCsv(itemCat),
                escapeCsv(itemTotal),
                escapeCsv(o.status),
                escapeCsv(o.timelineStage || "Order Placed"),
                escapeCsv(new Date(o.createdAt).toISOString())
            ].join(","));
        }

        const csvString = rows.join("\r\n");
        const buffer = Buffer.from(csvString, "utf-8");
        const filename = `verma-enterprises-orders-${new Date().toISOString().slice(0, 10)}.csv`;

        setArtifact({
            buffer,
            filename,
            contentType: "text/csv; charset=utf-8"
        });

        return { filename, count: filtered.length, size: buffer.length };
    });
}

module.exports = { initQueueHandlers };
