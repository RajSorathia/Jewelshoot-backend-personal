import { getPool } from '../config/database.js';
import { AppError } from '../utils/AppError.js';
import { CREDIT_COST_PER_IMAGE } from '../config/credits.js';
import { logger } from '../utils/logger.js';

/**
 * Atomically deduct credits for an image generation.
 * Throws AppError(402) when balance is insufficient.
 */
export async function deductCreditsForGeneration(userId, cost = CREDIT_COST_PER_IMAGE) {
    const pool = getPool();

    const result = await pool.query(
        'UPDATE users SET credits = credits - $1, updated_at = NOW() WHERE id = $2 AND credits >= $1 RETURNING credits',
        [cost, userId]
    );

    if (result.rows.length === 0) {
        const balanceRes = await pool.query('SELECT credits FROM users WHERE id = $1', [userId]);
        const balance = balanceRes.rows[0]?.credits ?? 0;
        throw new AppError(
            `Not enough credits to generate an image. Cost: ${cost}, balance: ${balance}.`,
            402
        );
    }

    return result.rows[0].credits;
}

/**
 * Refund credits when a generation fails after deduction.
 * Best-effort; logs failures but does not throw.
 */
export async function refundCredits(userId, amount) {
    if (!amount || amount <= 0) return null;
    const pool = getPool();
    try {
        const res = await pool.query(
            'UPDATE users SET credits = credits + $1, updated_at = NOW() WHERE id = $2 RETURNING credits',
            [amount, userId]
        );
        return res.rows[0]?.credits ?? null;
    } catch (err) {
        logger.error(`Failed to refund ${amount} credits for user ${userId}: ${err.message}`);
        return null;
    }
}

export async function getUserCredits(userId) {
    const pool = getPool();
    const res = await pool.query('SELECT credits FROM users WHERE id = $1', [userId]);
    return res.rows[0]?.credits ?? 0;
}

