import { getPool } from '../config/database.js';
import { AppError } from '../utils/AppError.js';
import axios from 'axios';

/**
 * GET /api/generated-images — Get all generated images for the authenticated user
 */
export const getUserGenerations = async (req, res, next) => {
    try {
        const pool = getPool();
        const result = await pool.query(
            `SELECT id, original_image, generated_image, product_type, photoshoot_type, status, created_at
             FROM generation_history 
             WHERE user_id = $1 
             ORDER BY created_at DESC`,
            [req.user.id]
        );

        res.status(200).json({
            status: 'success',
            results: result.rows.length,
            data: result.rows,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Save a generation to history (called internally after successful generation)
 */
export const saveGeneration = async (userId, data) => {
    const pool = getPool();
    const { originalImage, generatedImage, productType, photoshootType } = data;

    await pool.query(
        `INSERT INTO generation_history (user_id, original_image, generated_image, product_type, photoshoot_type)
         VALUES ($1, $2, $3, $4, $5)`,
        [userId, originalImage, generatedImage, productType, photoshootType]
    );
};

/**
 * GET /api/generated-images/download?url=...&filename=... â€” Proxy download to avoid CORS
 */
export const proxyDownload = async (req, res, next) => {
    try {
        const { url, filename } = req.query;
        if (!url) return next(new AppError('url query param is required.', 400));

        const parsed = new URL(url);
        // Basic host allowlist to reduce misuse
        const allowedHosts = ['s3.amazonaws.com', 'amazonaws.com'];
        if (!allowedHosts.some((host) => parsed.hostname.endsWith(host))) {
            return next(new AppError('Unsupported file host.', 400));
        }

        const response = await axios.get(url, { responseType: 'arraybuffer' });
        const contentType = response.headers['content-type'] || 'application/octet-stream';
        const safeName = (filename || parsed.pathname.split('/').pop() || 'asset.png').replace(/[^a-zA-Z0-9._-]/g, '_');

        res.setHeader('Content-Type', contentType);
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
        if (response.headers['content-length']) {
            res.setHeader('Content-Length', response.headers['content-length']);
        }

        return res.send(Buffer.from(response.data));
    } catch (error) {
        next(error);
    }
};

/**
 * DELETE /api/generated-images/:id — Delete a specific generation
 */
export const deleteGeneration = async (req, res, next) => {
    try {
        const pool = getPool();
        const { id } = req.params;

        const result = await pool.query(
            'DELETE FROM generation_history WHERE id = $1 AND user_id = $2 RETURNING id',
            [id, req.user.id]
        );

        if (result.rows.length === 0) {
            return next(new AppError('Generation not found or unauthorized.', 404));
        }

        res.status(200).json({
            status: 'success',
            message: 'Generation deleted successfully.',
        });
    } catch (error) {
        next(error);
    }
};
