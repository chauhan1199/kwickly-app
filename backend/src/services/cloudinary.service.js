const { v2: cloudinary } = require('cloudinary');
const sharp = require('sharp');
const logger = require('../helpers/logger.helper');

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
});

/**
 * Extracts Cloudinary public_id from a URL or returns as-is if already a public_id.
 * @param {String} urlOrPublicId
 * @returns {String|null}
 */
const extractPublicId = (urlOrPublicId) => {
    if (!urlOrPublicId) return null;
    // Already a public_id (no http)
    if (!urlOrPublicId.startsWith('http')) return urlOrPublicId;
    // Parse from URL: ...upload/v1234/folder/filename.webp -> folder/filename
    const parts = urlOrPublicId.split('/');
    const uploadIdx = parts.indexOf('upload');
    if (uploadIdx === -1) return null;
    const folderAndFile = parts.slice(uploadIdx + 1).join('/');
    // Remove version prefix if present (v1234567890/)
    const withoutVersion = folderAndFile.replace(/^v\d+\//, '');
    // Remove file extension
    return withoutVersion.replace(/\.[^.]+$/, '');
};

/**
 * Compresses a buffer to WEBP and uploads it to Cloudinary via stream.
 * @param {Buffer} fileBuffer - The original file buffer from Multer.
 * @param {String} folderPath - The folder path in Cloudinary (e.g., 'kwickly/customers').
 * @returns {Promise<Object>} - Resolves with { url, public_id }
 */
const uploadImage = async (fileBuffer, folderPath = 'kwickly/misc') => {
    try {
        let uploadBuffer = fileBuffer;
        let formatOption = {};
        try {
            uploadBuffer = await sharp(fileBuffer)
                .resize({ width: 1024, withoutEnlargement: true })
                .webp({ quality: 80 })
                .toBuffer();
            formatOption = { format: 'webp' };
        } catch (sharpErr) {
            logger.warn(`[Cloudinary Service] Sharp conversion skipped: ${sharpErr.message}`);
            uploadBuffer = fileBuffer;
        }

        // Upload to Cloudinary using upload_stream
        const uploadResult = await new Promise((resolve, reject) => {
            const uploadStream = cloudinary.uploader.upload_stream(
                { folder: folderPath, resource_type: 'auto', ...formatOption },
                (error, result) => {
                    if (error) reject(error);
                    else resolve(result);
                }
            );
            uploadStream.end(uploadBuffer);
        });

        return {
            url: uploadResult.secure_url,
            public_id: uploadResult.public_id
        };
    } catch (error) {
        logger.error(`[Cloudinary Service] Upload failed: ${error.message}`);
        throw new Error('Image upload failed');
    }
};

/**
 * Deletes an image from Cloudinary using its public_id.
 * @param {String} publicId - The public_id of the image in Cloudinary.
 * @returns {Promise<void>}
 */
const deleteImage = async (publicId) => {
    try {
        if (!publicId) return;
        await cloudinary.uploader.destroy(publicId, { invalidate: true }); // also the copies its delivery network keeps
    } catch (error) {
        logger.error(`[Cloudinary Service] Delete failed for ${publicId}: ${error.message}`);
        // Do not throw, deletion failures shouldn't break the main flow usually
    }
};

/** True when any record other than `ownerDocId` still shows this image. */
const isUsedElsewhere = async (publicId, ownerDocId) => {
    const url = new RegExp(`/${publicId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\.|\\?|#|$)`);
    const { Banner, Promotion } = require('../modules/promotion/promotion.model');
    const kyc = [{ 'kyc.documents.url': url }, { 'kyc.documents.public_id': publicId }];
    const checks = [
        [require('../modules/customer/customer.model'), [{ profileImage: url }, ...kyc]],
        [require('../modules/shop/shop.model'), [{ logoUrl: url }, { bannerUrl: url }, ...kyc]],
        [require('../modules/product/product.model'), [{ imageUrl: url }]],
        [require('../modules/category/category.model'), [{ imageUrl: url }, { 'subcategories.imageUrl': url }]],
        [require('../modules/job/job.model'), [{ media: url }, { 'completionDetails.media': url }, { 'workPhotos.before': url }, { 'workPhotos.after': url }]],
        [require('../modules/chat/message.model'), [{ mediaUrl: url }]],
        [require('../modules/settings/settings.model'), [{ 'branding.logoUrl': url }, { 'branding.iconUrl': url }]],
        [Banner, [{ imageUrl: url }]],
        [Promotion, [{ imageUrl: url }]],
    ];
    const found = await Promise.all(checks.map(([Model, $or]) => Model.exists({ _id: { $ne: ownerDocId }, $or })));
    return found.some(Boolean);
};

/**
 * Cleans up an old image from Cloudinary. Accepts a URL, public_id, or doc object.
 * @param {String|Object} imageRef - URL string, public_id string, or doc with .url/.public_id
 * @param {String|ObjectId} [ownerDocId] - Record the image is being removed from. Users can save any
 *   image link on their own profile, shop or product, so when this is given the file is kept if
 *   another record also uses it. Otherwise anyone could delete someone else's picture.
 * @returns {Promise<void>}
 */
const cleanupImage = async (imageRef, ownerDocId) => {
    if (!imageRef) return;
    const publicId = typeof imageRef === 'object'
        ? imageRef.public_id || extractPublicId(imageRef.url)
        : extractPublicId(imageRef);
    if (!publicId) return;
    if (ownerDocId) {
        try {
            if (await isUsedElsewhere(publicId, ownerDocId)) return;
        } catch (error) {
            logger.error(`[Cloudinary Service] Kept ${publicId}, usage check failed: ${error.message}`);
            return;
        }
    }
    await deleteImage(publicId);
};

/**
 * Converts Base64 to Buffer and uploads it.
 * @param {String} base64String
 * @param {String} folderPath
 */
const uploadBase64 = async (base64String, folderPath) => {
    // Remove data:image/jpeg;base64, prefix if present
    const base64Data = base64String.replace(/^data:image\/\w+;base64,/, '');
    const buffer = Buffer.from(base64Data, 'base64');
    return uploadImage(buffer, folderPath);
};

module.exports = {
    uploadImage,
    uploadBase64,
    deleteImage,
    extractPublicId,
    cleanupImage
};
