const multer = require("multer");
const cloudinary = require("../config/cloudinary");

/* Sanitize file name — allows any name, removes unsafe characters */
function sanitizeFileName(originalName) {
    return originalName
        .replace(/\s+/g, "_")
        .replace(/[^a-zA-Z0-9._\-]/g, "")
        .replace(/_{2,}/g, "_")
        .toLowerCase();
}

function getResourceType(mimetype) {
    if (mimetype === "application/pdf") return "raw";
    if (mimetype.startsWith("image/")) return "image";
    if (mimetype.startsWith("video/")) return "video";
    return "raw";
}

/* File Filter — accept PDF, JPG, PNG, JPEG, WEBP, AVIF, HEIC */
function fileFilter(req, file, cb) {
    const allowedTypes = [
        "application/pdf",
        "image/jpeg",
        "image/jpg",
        "image/png",
        "image/webp",
        "image/avif",
        "image/heic",
        "image/heif",
        "application/octet-stream"
    ];

    const extension = file.originalname.toLowerCase();
    const isModernOrHeicByExtension =
        extension.endsWith(".heic") ||
        extension.endsWith(".heif") ||
        extension.endsWith(".avif") ||
        extension.endsWith(".webp");

    if (allowedTypes.includes(file.mimetype) || isModernOrHeicByExtension) {
        cb(null, true);
    } else {
        cb(new Error(`File type not supported: ${file.originalname}`), false);
    }
}

/* Parse multipart uploads into memory first, then push to Cloudinary concurrently */
const memoryMulter = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 10 * 1024 * 1024,
        files: 25
    },
    fileFilter
});

function uploadBufferToCloudinary(file) {
    return new Promise((resolve, reject) => {
        const safeName = sanitizeFileName(file.originalname.replace(/\.[^/.]+$/, "")) || "file";
        const ext = file.originalname.toLowerCase();
        const isPdf = file.mimetype === "application/pdf" || ext.endsWith(".pdf");
        const isAvif = file.mimetype === "image/avif" || ext.endsWith(".avif");

        const options = {
            folder: "verma-enterprises",
            resource_type: isPdf ? "raw" : getResourceType(file.mimetype),
            public_id: `${safeName}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            format: isPdf ? "pdf" : isAvif ? "avif" : "webp"
        };

        const stream = cloudinary.uploader.upload_stream(options, (err, result) => {
            if (err) return reject(err);
            const url = result?.secure_url || result?.url || "";
            file.path = url;
            file.secure_url = url;
            file.filename = result?.public_id || options.public_id;
            resolve(file);
        });

        stream.end(file.buffer);
    });
}

async function uploadParsedFilesConcurrently(req, res, next) {
    const files = Array.isArray(req.files)
        ? req.files
        : (req.file ? [req.file] : []);

    if (!files.length) return next();

    try {
        const CONCURRENCY = 15;
        for (let i = 0; i < files.length; i += CONCURRENCY) {
            await Promise.all(files.slice(i, i + CONCURRENCY).map(uploadBufferToCloudinary));
        }
        next();
    } catch (err) {
        next(err);
    }
}

const upload = {
    array(fieldName, maxCount) {
        const parse = memoryMulter.array(fieldName, maxCount);
        return (req, res, next) => parse(req, res, err => {
            if (err) return next(err);
            uploadParsedFilesConcurrently(req, res, next);
        });
    },
    single(fieldName) {
        const parse = memoryMulter.single(fieldName);
        return (req, res, next) => parse(req, res, err => {
            if (err) return next(err);
            uploadParsedFilesConcurrently(req, res, next);
        });
    }
};

/* Upload Error Handler Middleware */
/* Use this AFTER all routes in server.js */
function handleUploadError(err, req, res, next) {

    console.error("Upload Error Full Object:", err);
    console.error("Upload Error JSON:", JSON.stringify(err, null, 2));
    console.error("Upload Error Stack:", err?.stack || "No stack available");

    /* Password-protected PDF */
    if (err?.message === "Request aborted") {
    return res.status(400).json({
        success: false,
        message: "Upload was interrupted. Please try again."
    });
}
    if (
        err?.message?.toLowerCase().includes("password") ||
        err?.message?.toLowerCase().includes("password-protected")
    ) {
        return res.status(400).json({
            success: false,
            message: "This PDF is password-protected. Please remove the password and try again."
        });
    }

    /* Invalid / corrupted PDF */
    if (err?.message?.toLowerCase().includes("invalid pdf")) {
        return res.status(400).json({
            success: false,
            message: "This file appears to be corrupted or is not a valid PDF. Please try a different file."
        });
    }

    /* Unsupported file type */
    if (err?.message?.toLowerCase().includes("file type not supported")) {
        return res.status(400).json({
            success: false,
            message: err.message
        });
    }

    /* File too large or too many files */
    if (err?.code === "LIMIT_FILE_SIZE") {
        return res.status(400).json({
            success: false,
            message: "File is too large. Maximum allowed size is 10 MB per file."
        });
    }

    if (err?.code === "LIMIT_UNEXPECTED_FILE" || err?.code === "LIMIT_FILE_COUNT") {
        return res.status(400).json({
            success: false,
            message: "Too many files uploaded in one batch (maximum 25 documents allowed)."
        });
    }

    /* Generic fallback */
    return res.status(500).json({
        success: false,
        message: err?.message || "Upload failed. Please try again."
    });
}

module.exports = { upload, handleUploadError };