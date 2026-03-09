import { analyzeProduct, generateImage, validateBatchCompliance } from '../services/geminiService.js';
import { saveGeneration } from './historyController.js';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';
import { uploadBase64ImageToS3 } from '../services/s3Service.js';
import { getPool } from '../config/database.js';
import { deductCreditsForGeneration, refundCredits } from '../services/creditService.js';
import { CREDIT_COST_PER_IMAGE } from '../config/credits.js';

/* ── Legacy stub (kept for backward compat) ─────────────────────────────── */
export const analyzeController = async (req, res, next) => {
    return next(new AppError('Use /api/analyze for Gemini-powered product analysis.', 400));
};

export const generateController = async (req, res, next) => {
    return next(new AppError('Standard generation endpoint deprecated, use /api/tryon or /api/generate-model', 400));
};

/* ── Existing fal.ai try-on controller (unchanged) ──────────────────────── */
export const tryonController = async (req, res, next) => {
    let creditsReserved = false;
    let remainingCredits = null;
    try {
        const { image, productType, photoshootType } = req.body;

        if (!req.user) {
            return next(new AppError('Authentication required to generate images.', 401));
        }

        if (!image) return next(new AppError('Image data is required.', 400));
        if (!productType) return next(new AppError('productType is required. Must be one of: Bracelet, Ring, Necklace, Earrings, Anklet, Other.', 400));
        if (!photoshootType) return next(new AppError('photoshootType is required. Must be one of: Model Photography, Product Only Studio, Close-Up Detail, Outdoor Lifestyle, Luxury Editorial.', 400));

        if (typeof tryOnService === 'undefined' || typeof tryOnService?.generateTryOn !== 'function') {
            return next(new AppError('Try-on service is not configured.', 503));
        }

        remainingCredits = await deductCreditsForGeneration(req.user.id);
        creditsReserved = true;

        const generatedResult = await tryOnService.generateTryOn(image, { productType, photoshootType });

        let finalImageUrl = generatedResult;

        if (req.user) {
            try {
                const pool = getPool();
                const userRes = await pool.query('SELECT name FROM users WHERE id = $1', [req.user.id]);
                const username = userRes.rows[0]?.name || 'unknown_user';

                finalImageUrl = await uploadBase64ImageToS3(generatedResult, username);

                await saveGeneration(req.user.id, {
                    originalImage: image.substring(0, 500),
                    generatedImage: finalImageUrl,
                    productType,
                    photoshootType,
                });
            } catch (saveError) {
                logger.error('Failed to save generation to history or S3:', saveError.message);
            }
        }

        res.status(200).json({ status: 'success', url: finalImageUrl, credits: remainingCredits });
    } catch (error) {
        if (creditsReserved && req.user?.id) {
            await refundCredits(req.user.id, CREDIT_COST_PER_IMAGE);
        }
        next(error);
    }
};

/* ── NEW: Gemini product analysis controller ───────────────────────────── */
export const analyzeProductController = async (req, res, next) => {
    try {
        const { image } = req.body;
        if (!image) return next(new AppError('image is required.', 400));

        const analysis = await analyzeProduct(image);
        res.status(200).json({ status: 'success', analysis });
    } catch (error) {
        next(error);
    }
};

/* ── NEW: Gemini image generation controller ───────────────────────────── */
export const generateModelController = async (req, res, next) => {
    let creditsReserved = false;
    let remainingCredits = null;
    try {
        const { prompt, image, referenceImage, aspectRatio = '1:1', size } = req.body;
        if (!prompt) return next(new AppError('prompt is required.', 400));

        if (!req.user) {
            return next(new AppError('Authentication required to generate images.', 401));
        }

        const validRatios = ['1:1', '3:4', '4:3', '9:16', '16:9'];
        if (!validRatios.includes(aspectRatio)) {
            return next(new AppError(`aspectRatio must be one of: ${validRatios.join(', ')}`, 400));
        }

        const normalizedSize = typeof size === 'string' ? size.trim() : size ? String(size).trim() : undefined;
        if (normalizedSize && normalizedSize.length > 120) {
            return next(new AppError('size is too long. Keep it under 120 characters.', 400));
        }

        remainingCredits = await deductCreditsForGeneration(req.user.id);
        creditsReserved = true;

        const imageDataUri = await generateImage(prompt, image, referenceImage, aspectRatio, normalizedSize);

        let finalImageUrl = imageDataUri;

        if (req.user) {
            try {
                const pool = getPool();
                const userRes = await pool.query('SELECT name FROM users WHERE id = $1', [req.user.id]);
                const username = userRes.rows[0]?.name || 'unknown_user';

                finalImageUrl = await uploadBase64ImageToS3(imageDataUri, username);

                await saveGeneration(req.user.id, {
                    originalImage: image ? image.substring(0, 500) : '',
                    generatedImage: finalImageUrl,
                    productType: 'Model Generation',
                    photoshootType: 'Gemini Model',
                });
            } catch (saveError) {
                logger.error('Failed to save Gemini generation to history or S3:', saveError.message);
                throw new AppError('Database/S3 Save Error: ' + saveError.message, 500);
            }
        }

        res.status(200).json({ status: 'success', url: finalImageUrl, credits: remainingCredits });
    } catch (error) {
        if (creditsReserved && req.user?.id) {
            await refundCredits(req.user.id, CREDIT_COST_PER_IMAGE);
        }
        next(error);
    }
};

/* ── NEW: Gemini batch compliance check controller ─────────────────────── */
export const validateComplianceController = async (req, res, next) => {
    try {
        const { imageUrls } = req.body;
        if (!imageUrls || !Array.isArray(imageUrls) || imageUrls.length === 0) {
            return next(new AppError('imageUrls must be a non-empty array.', 400));
        }

        const results = await validateBatchCompliance(imageUrls);
        res.status(200).json({ status: 'success', results });
    } catch (error) {
        next(error);
    }
};
