const multer = require('multer');
const { StatusCodes } = require('http-status-codes');
const { errorResponse } = require('../helpers/response.helper');
const { inspectFileBuffer } = require('../helpers/uploadValidation.helper');

const allowedMimes = new Set([
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/heic',
    'image/heif',
    'video/mp4',
    'video/quicktime',
    'video/webm',
    'video/3gpp',
    'application/pdf',
    'application/octet-stream'
]);

const memoryUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 25 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const mime = (file.mimetype || '').toLowerCase();
        if (mime === 'image/svg+xml' || !allowedMimes.has(mime)) {
            const err = new Error(`File type '${file.mimetype}' not allowed. Only raster photos, PDFs, and videos are allowed.`);
            err.statusCode = StatusCodes.BAD_REQUEST;
            return cb(err, false);
        }
        cb(null, true);
    }
});

const verifyUploadedFileBuffer = (req, res, next) => {
    if (!req.file) return next();
    const check = inspectFileBuffer(req.file.buffer, (req.file.mimetype || '').toLowerCase());
    if (!check.ok) {
        return errorResponse(res, check.reason, StatusCodes.BAD_REQUEST);
    }
    next();
};

const upload = {
    single: (fieldName) => {
        return [memoryUpload.single(fieldName), verifyUploadedFileBuffer];
    }
};

module.exports = upload;
