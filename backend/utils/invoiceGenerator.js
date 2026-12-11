const fs   = require("fs");
const path = require("path");
const PDFDocument = require("pdfkit");

const SHOP_INFO = {
    name:     "Verma Enterprises",
    tagline:  "Authorised Digital Seva & CSC Centre",
    address1: "Dasarthapur Chowk, Mangalpur Road",
    address2: "West Champaran, Bihar — 845105",
    phone:    "+91 95468 53220",
    telHref:  "tel:+919546853220",
    waHref:   "https://wa.me/919546853220",
    email:    "vermaenterprises220@gmail.com",
    mailHref: "mailto:vermaenterprises220@gmail.com",
    website:  "https://vermaenterprises.vercel.app/",
    hours:    "Mon–Sun · 10:00 AM – 7:00 PM"
};

function resolveShopLogoPath() {
    const candidates = [
        path.join(__dirname, "../assets/logo.png"),
        path.join(__dirname, "../../frontend/logo.png")
    ];
    for (const p of candidates) {
        if (fs.existsSync(p)) return p;
    }
    return null;
}

function addClickableText(doc, label, x, y, url, opts = {}) {
    const { align = "left", width = null, underline = true } = opts;
    const textW = doc.widthOfString(label);
    const textH = doc.currentLineHeight(true) || 12;
    const drawW = width || Math.ceil(textW) + 4;
    let linkX = x;
    if (width && align === "right") linkX = x + Math.max(0, width - textW);
    else if (width && align === "center") linkX = x + Math.max(0, (width - textW) / 2);

    doc.text(label, x, y, { width: drawW, align, underline, lineBreak: false });
    const boxW = Math.min(textW, drawW);
    if (Number.isFinite(linkX) && Number.isFinite(y) && boxW > 0 && textH > 0) {
        doc.link(linkX, y, boxW, textH, url);
    }
}

/**
 * Generates a single-page branded Verma Enterprises invoice PDF Buffer.
 * Zero extra margins ensure strict 1-page A4 output with clickable contact links.
 */
function buildInvoiceBuffer(order) {
    return new Promise((resolve, reject) => {
        try {
            const service     = order.service || {};
            const cardDetails = order.cardOrderDetails || {};
            const isCardOrder = order.orderType === "marriage-card" || (!order.service && Boolean(cardDetails.cardTitle));
            const user        = order.user || {};
            const invoiceDate = new Date(order.updatedAt || order.createdAt || Date.now());
            const createdDate = new Date(order.createdAt || Date.now());
            const orderShort  = String(order._id || "000000").slice(-6).toUpperCase();
            const invoiceNo   = `VE-${invoiceDate.getFullYear()}-${orderShort}`;

            const appCharge   = isCardOrder
                ? Number(cardDetails.totalPrice ?? 0)
                : Number(service.applicationCharge ?? service.basePrice ?? 0);
            const servCharge  = isCardOrder ? 0 : Number(service.serviceCharge ?? 0);
            const total       = isCardOrder
                ? Number(cardDetails.totalPrice ?? appCharge)
                : Number(service.finalPrice ?? (appCharge + servCharge));
            const payStatus   = order.paymentStatus || "unpaid";
            const paidAmt     = payStatus === "paid" ? total : Math.min(total, Math.max(0, Number(order.paidAmount) || 0));
            const dueAmt      = payStatus === "paid" ? 0 : Math.max(0, total - paidAmt);

            const pillBg = payStatus === "paid" ? "#065F46" : (payStatus === "advance" ? "#4C1D95" : "#9A3412");
            const pillFg = payStatus === "paid" ? "#A7F3D0" : (payStatus === "advance" ? "#DDD6FE" : "#FED7AA");
            const pillTxt = payStatus === "paid"
                ? "PAID · COMPLETED"
                : (payStatus === "advance" ? "ADVANCE PAID" : "UNPAID · DUE");

            /* Zero bottom margin prevents PDFKit from auto-splitting to Page 2/3 */
            const doc = new PDFDocument({
                size: "A4",
                margins: { top: 0, bottom: 0, left: 42, right: 42 },
                info: {
                    Title:    `Invoice ${invoiceNo} — ${SHOP_INFO.name}`,
                    Author:   SHOP_INFO.name,
                    Subject:  `Service Invoice for ${service.name || "Digital Service"}`,
                    Keywords: "Verma Enterprises, Digital Seva, CSC Invoice"
                }
            });

            const chunks = [];
            doc.on("data", chunk => chunks.push(chunk));
            doc.on("end", () => {
                resolve({
                    buffer: Buffer.concat(chunks),
                    filename: `VermaEnterprises-Invoice-${invoiceNo}.pdf`,
                    invoiceNo
                });
            });
            doc.on("error", reject);

            const W = doc.page.width;   // 595.28
            const H = doc.page.height;  // 841.89
            const M = 42;
            const CW = W - M * 2;       // 511.28

            /* ── 1. DARK HEADER BAND (0..118 pt) ── */
            doc.rect(0, 0, W, 118).fill("#090E1A");
            doc.rect(0, 115, W, 3).fill("#14B8A6");

            const logoPath = resolveShopLogoPath();
            const textStartX = logoPath ? M + 58 : M;
            if (logoPath) {
                doc.image(logoPath, M, 28, { width: 46, height: 46 });
            }

            doc.font("Helvetica-Bold").fontSize(19).fillColor("#FFFFFF")
               .text("VERMA ENTERPRISES", textStartX, 27, { width: 250, lineBreak: false });

            doc.font("Helvetica").fontSize(9.5).fillColor("#5EEAD4")
               .text(SHOP_INFO.tagline, textStartX, 51, { width: 250, lineBreak: false });

            doc.font("Helvetica").fontSize(8.5).fillColor("#93C5FD");
            addClickableText(doc, SHOP_INFO.website, textStartX, 66, SHOP_INFO.website, { width: 250 });

            /* Right-side Invoice Title & Metadata */
            doc.font("Helvetica-Bold").fontSize(20).fillColor("#14B8A6")
               .text("INVOICE", W - M - 180, 26, { width: 180, align: "right", lineBreak: false });

            doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#F8FAFC")
               .text(`#${invoiceNo}`, W - M - 180, 52, { width: 180, align: "right", lineBreak: false });

            doc.font("Helvetica").fontSize(8.5).fillColor("#CBD5E1")
               .text(`Date: ${invoiceDate.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}`, W - M - 180, 67, {
                   width: 180, align: "right", lineBreak: false
               });

            /* Status Pill */
            doc.roundedRect(W - M - 102, 83, 102, 18, 9).fill(pillBg);
            doc.font("Helvetica-Bold").fontSize(7.8).fillColor(pillFg)
               .text(pillTxt, W - M - 102, 88, { width: 102, align: "center", lineBreak: false });

            /* ── 2. TWO-COLUMN INFO CARDS (136..244 pt) ── */
            const cardY = 136;
            const cardH = 108;
            const cardW = (CW - 14) / 2;

            /* Left Card: BILLED TO */
            doc.roundedRect(M, cardY, cardW, cardH, 8).fillAndStroke("#F8FAFC", "#CBD5E1");
            doc.font("Helvetica-Bold").fontSize(8).fillColor("#0F766E")
               .text("BILLED TO CUSTOMER", M + 14, cardY + 12, { lineBreak: false });
            doc.font("Helvetica-Bold").fontSize(12).fillColor("#0F172A")
               .text(String(user.name || "Customer"), M + 14, cardY + 28, { width: cardW - 28, ellipsis: true, lineBreak: false });
            doc.font("Helvetica").fontSize(9.5).fillColor("#334155")
               .text(`Contact: ${String(user.identifier || "N/A")}`, M + 14, cardY + 47, { width: cardW - 28, ellipsis: true, lineBreak: false });
            doc.font("Helvetica").fontSize(8.5).fillColor("#64748B")
               .text(`Order Ref: ${String(order._id || invoiceNo)}`, M + 14, cardY + 64, { width: cardW - 28, ellipsis: true, lineBreak: false })
               .text(`Stage: ${String(order.timelineStage || "Completed")}`, M + 14, cardY + 79, { width: cardW - 28, ellipsis: true, lineBreak: false });

            /* Right Card: ISSUED BY (Original Shop Address & Single Clickable Contact) */
            const rightX = M + cardW + 14;
            doc.roundedRect(rightX, cardY, cardW, cardH, 8).fillAndStroke("#F8FAFC", "#CBD5E1");
            doc.font("Helvetica-Bold").fontSize(8).fillColor("#0F766E")
               .text("ISSUED BY / SERVICE CENTRE", rightX + 14, cardY + 12, { lineBreak: false });
            doc.font("Helvetica-Bold").fontSize(11).fillColor("#0F172A")
               .text(SHOP_INFO.name, rightX + 14, cardY + 28, { width: cardW - 28, lineBreak: false });
            doc.font("Helvetica").fontSize(8.8).fillColor("#334155")
               .text(SHOP_INFO.address1, rightX + 14, cardY + 44, { width: cardW - 28, lineBreak: false })
               .text(SHOP_INFO.address2, rightX + 14, cardY + 57, { width: cardW - 28, lineBreak: false });

            doc.font("Helvetica-Bold").fontSize(8.8).fillColor("#0F766E");
            addClickableText(doc, `Phone: ${SHOP_INFO.phone}`, rightX + 14, cardY + 73, SHOP_INFO.telHref, { width: cardW - 28 });
            doc.font("Helvetica").fontSize(8.8).fillColor("#2563EB");
            addClickableText(doc, `Email: ${SHOP_INFO.email}`, rightX + 14, cardY + 87, SHOP_INFO.mailHref, { width: cardW - 28 });

            /* ── 3. ITEMIZED SERVICE FEE TABLE (264..404 pt) ── */
            const tblY = 264;
            doc.roundedRect(M, tblY, CW, 28, 6).fill("#0F172A");

            doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#E2E8F0")
               .text("#", M + 12, tblY + 10, { width: 22, lineBreak: false })
               .text("SERVICE & FEE DESCRIPTION", M + 38, tblY + 10, { width: 260, lineBreak: false })
               .text("CATEGORY", M + 310, tblY + 10, { width: 110, lineBreak: false })
               .text("AMOUNT", W - M - 88, tblY + 10, { width: 76, align: "right", lineBreak: false });

            const svcName = isCardOrder
                ? `${cardDetails.cardTitle || "Marriage Card"} (${cardDetails.quantity || 1} pcs)`
                : String(service.name || "Digital Seva Application");
            const svcCat  = isCardOrder
                ? `Size: ${cardDetails.actualSize || "Standard"}`
                : String(service.category || "Digital Services");

            /* Row 1: Portal / Application Charge */
            const r1Y = tblY + 30;
            doc.rect(M, r1Y, CW, 36).fill("#FFFFFF");
            doc.moveTo(M, r1Y + 36).lineTo(W - M, r1Y + 36).lineWidth(0.6).strokeColor("#E2E8F0").stroke();

            doc.font("Helvetica-Bold").fontSize(9).fillColor("#64748B")
               .text("01", M + 12, r1Y + 12, { width: 22, lineBreak: false });
            doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#0F172A")
               .text(svcName, M + 38, r1Y + 8, { width: 264, ellipsis: true, lineBreak: false });
            doc.font("Helvetica").fontSize(8).fillColor("#64748B")
               .text("Application / Official Form Fee", M + 38, r1Y + 21, { width: 264, lineBreak: false });
            doc.font("Helvetica").fontSize(8.5).fillColor("#475569")
               .text(svcCat, M + 310, r1Y + 13, { width: 110, ellipsis: true, lineBreak: false });
            doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#0F172A")
               .text(`Rs. ${appCharge.toLocaleString("en-IN")}`, W - M - 88, r1Y + 13, { width: 76, align: "right", lineBreak: false });

            /* Row 2: Digital Service & Processing Fee */
            const r2Y = r1Y + 37;
            doc.rect(M, r2Y, CW, 36).fill("#F8FAFC");
            doc.moveTo(M, r2Y + 36).lineTo(W - M, r2Y + 36).lineWidth(0.8).strokeColor("#CBD5E1").stroke();

            doc.font("Helvetica-Bold").fontSize(9).fillColor("#64748B")
               .text("02", M + 12, r2Y + 12, { width: 22, lineBreak: false });
            doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#0F172A")
               .text("Service & Document Verification Fee", M + 38, r2Y + 8, { width: 264, lineBreak: false });
            doc.font("Helvetica").fontSize(8).fillColor("#64748B")
               .text("Form Filing, Scanning, Processing & Live Tracking", M + 38, r2Y + 21, { width: 264, lineBreak: false });
            doc.font("Helvetica").fontSize(8.5).fillColor("#475569")
               .text("Service Fee", M + 310, r2Y + 13, { width: 110, lineBreak: false });
            doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#0F172A")
               .text(`Rs. ${servCharge.toLocaleString("en-IN")}`, W - M - 88, r2Y + 13, { width: 76, align: "right", lineBreak: false });

            /* ── 4. TOTALS SUMMARY & NOTES (424..534 pt) ── */
            const sumY = 424;

            /* Left box: Verification Note */
            doc.roundedRect(M, sumY, 265, 88, 8).fillAndStroke("#F0FDFA", "#99F6E4");
            doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#0F766E")
               .text("VERIFICATION & SUPPORT DETAILS", M + 12, sumY + 12, { lineBreak: false });
            doc.font("Helvetica").fontSize(8.3).fillColor("#134E4A")
               .text(`Order Placed: ${createdDate.toLocaleString("en-IN")}`, M + 12, sumY + 28, { width: 240, lineBreak: false })
               .text(`Completed On: ${invoiceDate.toLocaleString("en-IN")}`, M + 12, sumY + 42, { width: 240, lineBreak: false })
               .text(`Working Hours: ${SHOP_INFO.hours}`, M + 12, sumY + 56, { width: 240, lineBreak: false });
            doc.font("Helvetica-Bold").fontSize(8.3).fillColor("#0F766E");
            addClickableText(doc, "WhatsApp Help: +91 95468 53220", M + 12, sumY + 70, SHOP_INFO.waHref, { width: 240 });

            /* Right box: Totals & Payment Calculation */
            const totX = W - M - 230;
            doc.font("Helvetica").fontSize(8.6).fillColor("#475569")
               .text("Application Charge", totX, sumY - 2, { width: 130, lineBreak: false })
               .text(`Rs. ${appCharge.toLocaleString("en-IN")}`, totX + 130, sumY - 2, { width: 100, align: "right", lineBreak: false })
               .text("Service Charge", totX, sumY + 13, { width: 130, lineBreak: false })
               .text(`Rs. ${servCharge.toLocaleString("en-IN")}`, totX + 130, sumY + 13, { width: 100, align: "right", lineBreak: false })
               .text("Amount Paid", totX, sumY + 28, { width: 130, lineBreak: false });
            doc.font("Helvetica-Bold").fontSize(8.6).fillColor(paidAmt > 0 ? "#047857" : "#64748B")
               .text(`Rs. ${paidAmt.toLocaleString("en-IN")}`, totX + 130, sumY + 28, { width: 100, align: "right", lineBreak: false });
            doc.font("Helvetica").fontSize(8.6).fillColor("#475569")
               .text("Balance Due", totX, sumY + 43, { width: 130, lineBreak: false });
            doc.font("Helvetica-Bold").fontSize(8.6).fillColor(dueAmt > 0 ? "#B45309" : "#047857")
               .text(`Rs. ${dueAmt.toLocaleString("en-IN")}`, totX + 130, sumY + 43, { width: 100, align: "right", lineBreak: false });

            doc.roundedRect(totX, sumY + 60, 230, 40, 8).fill("#0A0910");
            const totLabel = payStatus === "paid"
                ? "TOTAL PAID"
                : (payStatus === "advance" ? "BALANCE DUE" : "UNPAID · DUE");
            const boxAmount = payStatus === "paid" ? total : dueAmt;
            doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#FFFFFF")
               .text(totLabel, totX + 12, sumY + 75, { width: 120, lineBreak: false });
            doc.font("Helvetica-Bold").fontSize(14).fillColor(payStatus === "paid" ? "#14B8A6" : "#FF5B1F")
               .text(`Rs. ${boxAmount.toLocaleString("en-IN")}`, totX + 130, sumY + 72, { width: 88, align: "right", lineBreak: false });

            /* ── 5. CLICKABLE PORTAL LINK & SIGNATORY (554..690 pt) ── */
            const sigY = 560;
            doc.moveTo(M, sigY).lineTo(W - M, sigY).lineWidth(0.8).strokeColor("#E2E8F0").stroke();

            doc.font("Helvetica-Bold").fontSize(9).fillColor("#0F172A")
               .text("Track orders & use free PDF / photo tools anytime online:", M, sigY + 18, { lineBreak: false });
            doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#2563EB");
            addClickableText(doc, SHOP_INFO.website, M, sigY + 34, SHOP_INFO.website);
            doc.font("Helvetica").fontSize(8.2).fillColor("#64748B")
               .text("This is a computer-generated verified receipt from Verma Enterprises.", M, sigY + 54, { lineBreak: false });

            /* Right-aligned Authorised Signatory Stamp Box */
            doc.roundedRect(W - M - 175, sigY + 14, 175, 60, 8).dash(3, { space: 2 }).strokeColor("#94A3B8").stroke().undash();
            doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#0F172A")
               .text("Authorised Signatory", W - M - 165, sigY + 26, { width: 155, align: "center", lineBreak: false });
            doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#0F766E")
               .text("Verma Enterprises", W - M - 165, sigY + 42, { width: 155, align: "center", lineBreak: false });
            doc.font("Helvetica").fontSize(7.8).fillColor("#64748B")
               .text("Digitally Verified · CSC Desk", W - M - 165, sigY + 55, { width: 155, align: "center", lineBreak: false });

            /* ── 6. ANCHORED SINGLE-PAGE DARK FOOTER BAR (756..841.89 pt) ── */
            const footY = H - 82;
            doc.rect(0, footY, W, 82).fill("#090E1A");
            doc.rect(0, footY, W, 2.5).fill("#14B8A6");

            doc.font("Helvetica-Bold").fontSize(9).fillColor("#FFFFFF")
               .text("Thank you for choosing Verma Enterprises — Digital Seva & CSC Centre", M, footY + 14, {
                   width: CW, align: "center", lineBreak: false
               });

            /* Single-line clickable links evenly positioned inside footer */
            const linkY = footY + 34;
            doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#5EEAD4");
            addClickableText(doc, "Website: vermaenterprises.vercel.app", M + 10, linkY, SHOP_INFO.website, { width: 175 });
            addClickableText(doc, `Call / WhatsApp: ${SHOP_INFO.phone}`, M + 195, linkY, SHOP_INFO.telHref, { width: 155 });
            addClickableText(doc, SHOP_INFO.email, M + 356, linkY, SHOP_INFO.mailHref, { width: 155 });

            doc.font("Helvetica").fontSize(8.2).fillColor("#94A3B8")
               .text(`${SHOP_INFO.address1}, ${SHOP_INFO.address2}   |   ${SHOP_INFO.hours}`, M, footY + 54, {
                   width: CW, align: "center", lineBreak: false
               });

            doc.end();
        } catch (err) {
            reject(err);
        }
    });
}

module.exports = { buildInvoiceBuffer };
