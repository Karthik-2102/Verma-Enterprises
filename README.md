# Verma Enterprises

A full-stack web application for **Verma Enterprises** (Authorised Digital Seva, CSC Centre & Printing Hub in West Champaran, Bihar). Customers can apply online for government, education, printing, ID card, and pension/welfare services, browse and directly order **Shaadi / Marriage Card** samples, track progress live, download 1-page PDF invoices, and use free client-side document/image tools without signing in.

**Live site:** [https://vermaenterprises.vercel.app/](https://vermaenterprises.vercel.app/)  
**Support:** +91 95468 53220 · `vermaenterprises220@gmail.com`

---

## Features

### Customer Portal (`frontend/index.html`)
- **Responsive Dark-First Design:** Dark default with light theme toggle (`ve-theme`) across mobile, tablet, and desktop.
- **Service Catalog:** Category tabs (Government, Education, Printing, ID Card, Pension & Welfare), synchronized navbar + catalog search with autocomplete, and hover quick previews.
- **Document Uploads & Order Tracking:** Up to 25 supporting documents uploaded to Cloudinary per service application, tracked live (`Order Placed -> Documents Verified -> Processing -> Ready for Delivery -> Completed`), with one-click completed document downloads and branded single-page clickable PDF invoices.
- **Shaadi & Marriage Card Showcase:** Smooth continuous horizontal slider showing all wedding card designs in uniform studio frames. Clicking any card opens its full uncropped image gallery, actual print size, paper finish, live stock count, quantity price calculator (100 card minimum), and direct ordering (`Order Placed -> Design Proof -> Printing -> Ready for Delivery -> Completed`).
- **Session Safety:** 30-minute idle timer with a 30-second **Continue Session / Logout** countdown modal, automatic tab-close logout via `sessionStorage`, browser refresh preservation on the active view, and logout when backing completely out to Home.

### Free Browser Tools (`frontend/tools.js` — No Login Required)
All conversions and compressions run locally in the browser for privacy:
- **Image Resizer:** Custom width/height, aspect lock, crop/fit, JPG/PNG/WEBP/HEIC support.
- **Image Compressor:** Target file-size input (KB/MB) with adaptive quality preservation.
- **Format Converter:** Images (JPG, PNG, WEBP), Word (`.docx` <-> PDF/HTML/TXT), Excel/CSV (`.xls`/`.xlsx` <-> CSV/PDF/JSON), Markdown/HTML -> PDF/TXT, Images -> PDF.
- **PDF Compressor:** Adaptive compression presets and target KB/MB size control.
- **PDF Merger & PDF Splitter:** Reorder multiple PDFs cleanly into one file or extract page ranges / split every page.
- **PDF Unlocker & Watermark Tool:** Unlock restricted/password PDFs cleanly or stamp diagonal watermarks.
- **PDF Page Organizer:** Rotate individual/all pages (90°/180°) and remove unwanted pages.

### Admin Control Console (`frontend/admin.html`)
- **Owner 2-Step Login Verification:** Requires valid credentials plus a **7-digit, single-use OTP** (valid 2 minutes) sent via branded logo email.
- **Dashboard & Orders:** Live counts (`Total`, `Pending`, `Completed`, `Rejected`), debounced order search, up to **25 final work files** uploaded per order, separate 5-stage timelines for Digital Services vs Shaadi Cards, rejection reason recording (with automatic stock restoration for rejected card orders), and background-queued CSV order exports.
- **Shaadi Cards Manager:** Upload up to 6 Cloudinary sample photos per card, set any custom dimensions (`actualSize`), paper finish, pricing (`per card`, `per 50 cards`, `per 100 cards`), default `1500` stock, `100` minimum order quantity, inline quick stock/price edits, full card edit modal, and confirmation-gated deletion.
- **Services & Revenue:** Add/edit/delete services with automatic fee totals, daily/weekly/monthly/all-time Chart.js revenue analytics, and Admin Profile 7-digit OTP password updates.

---

## Security & Privacy Architecture
- **Role & Ownership Enforcement:** `adminMiddleware` re-verifies user existence, `admin` role, and optional `ADMIN_EMAIL` allowlist in MongoDB on every admin route; invoice downloads strictly enforce order ownership (`req.user.id === order.user` or `admin`).
- **Brute-Force Protection:** **5 failed login or admin OTP attempts** lock the account for **30 minutes** (`423 Locked`).
- **Cryptographic Single-Use OTPs:** All OTP flows generate **7-digit** codes via `crypto.randomInt`, expire strictly at **2 minutes** (`120s`), and atomically mark/delete codes on first consumption.
- **HTTP Hardening:** `x-powered-by` disabled, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and strict origin CORS allowlist in `backend/server.js`.
- **Clean Secret Storage:** All database, email, JWT, and Cloudinary credentials remain strictly in `.env` (never committed to Git).

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | HTML5, CSS3, vanilla JavaScript |
| Backend | Node.js, Express 5, compression |
| Database | MongoDB (Mongoose) |
| Cloud Storage | Cloudinary (`multer-storage-cloudinary`, auto WebP/AVIF) |
| Auth & Security | JWT, bcrypt (12 rounds), crypto 7-digit OTP |
| Email | Resend API (`vermaenterprises.vercel.app/logo.png` branded HTML emails) |
| Server PDFs | PDFKit (1-page invoices with clickable phone/WhatsApp/email links) |
| Client Tools | jsPDF, PDF.js, pdf-lib, SheetJS, Mammoth, JSZip, heic2any, Chart.js |
| Hosting | Vercel (frontend) & Render (backend) |

---

## Project Structure

```
Verma-Enterprises/
├── backend/
│   ├── assets/                 # Server logo assets for PDF invoices
│   ├── config/
│   │   └── cloudinary.js       # Cloudinary credentials setup
│   ├── controllers/
│   │   └── orderController.js  # Service & card order creation, stock & invoice handlers
│   ├── middleware/
│   │   ├── adminMiddleware.js  # Verified DB admin & allowlist guard
│   │   ├── authMiddleware.js   # Verified JWT user lookup guard
│   │   └── uploadMiddleware.js # CloudinaryStorage multi-file upload handler
│   ├── models/
│   │   ├── Job.js              # Background job tracking (TTL 24h)
│   │   ├── MarriageCard.js     # Wedding card catalog & inventory schema
│   │   ├── Order.js            # Digital service & card orders + split timelines
│   │   ├── Otp.js              # 2-minute TTL OTP schema
│   │   ├── Service.js          # Digital service pricing & documents schema
│   │   └── User.js             # User/Admin schema + lockout tracking
│   ├── routes/
│   │   ├── authRoutes.js       # Register, login, owner 2FA OTP, resets
│   │   ├── cardRoutes.js       # Shaadi cards public catalog & admin CRUD
│   │   ├── jobRoutes.js        # Background job status & artifact downloads
│   │   ├── ordersRoutes.js     # Service/card ordering, timelines & invoices
│   │   ├── otpRoutes.js        # 7-digit single-use OTP endpoints
│   │   └── serviceRoutes.js    # Public catalog & admin service CRUD
│   ├── utils/
│   │   ├── emailTemplates.js   # Branded logo HTML OTP email builder
│   │   ├── invoiceGenerator.js # 1-page PDFKit invoice generator
│   │   ├── jobQueue.js         # Lightweight in-memory/MongoDB async queue
│   │   ├── registerQueueHandlers.js # Email, PDF invoice & CSV export jobs
│   │   └── securityHelpers.js  # 5-attempt/30-min lockouts & 7-digit OTP helpers
│   ├── .env                    # Environment variables (not committed)
│   ├── package.json
│   └── server.js               # Express app entry point
├── frontend/
│   ├── admin.html              # Admin Control Panel
│   ├── admin.js                # Admin orders, cards, services & charts controller
│   ├── adminstyle.css          # Admin responsive stylesheet
│   ├── core.js                 # Shared fetch dedup, idle timeout guard & animations
│   ├── index.html              # Customer landing page, tools, cards & dashboard
│   ├── script.js               # Customer portal, card slider & ordering logic
│   ├── style.css               # Customer responsive stylesheet
│   ├── tools.js                # Client-side PDF & image utilities
│   ├── robots.txt              # Search crawler directives
│   ├── sitemap.xml             # SEO sitemap
│   └── logo.png / .webp / .avif
├── .gitignore
├── package.json
└── README.md
```

---

## Local Setup & Run

### 1. Install Dependencies
```bash
git clone https://github.com/Karthik-2102/Verma-Enterprises.git
cd Verma-Enterprises
npm install
cd backend
npm install
```

### 2. Configure Environment Variables (`backend/.env`)
```dotenv
MONGO_URI=your_mongodb_connection_string
JWT_SECRET=your_long_random_jwt_secret

RESEND_API_KEY=your_resend_api_key
EMAIL_USER=your_gmail_address
EMAIL_PASS=your_gmail_app_password

CLOUD_NAME=your_cloudinary_cloud_name
CLOUD_API_KEY=your_cloudinary_api_key
CLOUD_API_SECRET=your_cloudinary_api_secret

# Optional security / branding overrides
ADMIN_EMAIL=vermaenterprises220@gmail.com
SHOP_LOGO_URL=https://vermaenterprises.vercel.app/logo.png
CORS_ORIGINS=https://vermaenterprises.vercel.app
```

### 3. Start Backend & Open Frontend
```bash
cd backend
npm start
```
Serve `frontend/index.html` locally via VS Code Live Server (`127.0.0.1:5500`) or any static server; `VECore.detectBackendOrigin()` automatically detects `http://127.0.0.1:5000` in local development and uses Render in production.

---

## Deployment
- **Backend (`backend/`) -> Render:** Build Command `npm install`, Start Command `npm start`, Root Directory `backend`, with all `backend/.env` keys added in Render Environment Variables.
- **Frontend (`frontend/`) -> Vercel:** Root Directory `frontend`. Vercel & Render auto-deploy automatically on pushing to `main`.

---

## License
Private and proprietary project for Verma Enterprises. Unauthorized copying or redistribution is not permitted.
