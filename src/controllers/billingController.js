import { getPool } from '../config/database.js';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';

export const CREDIT_PLANS = [
    { id: 'starter', name: 'Starter', price: 100, credits: 20, description: 'Kick off with a focused batch of renders.' },
    { id: 'creator', name: 'Creator', price: 500, credits: 100, description: 'Best for weekly drops and A/B tests.' },
    { id: 'pro', name: 'Pro', price: 1000, credits: 200, description: 'Scale campaigns with the lowest per-image cost.' },
];

export const listPlans = (req, res) => {
    res.status(200).json({ status: 'success', plans: CREDIT_PLANS });
};

export const purchaseCredits = async (req, res, next) => {
    try {
        const { planId } = req.body;
        if (!planId) return next(new AppError('planId is required.', 400));

        const plan = CREDIT_PLANS.find((p) => p.id === planId);
        if (!plan) return next(new AppError('Invalid plan selected.', 400));

        const pool = getPool();
        const result = await pool.query(
            'UPDATE users SET credits = credits + $1, updated_at = NOW() WHERE id = $2 RETURNING credits',
            [plan.credits, req.user.id]
        );

        const credits = result.rows[0]?.credits ?? 0;

        logger.info(`User ${req.user.id} purchased ${plan.credits} credits via plan ${plan.id}`);

        res.status(200).json({
            status: 'success',
            plan,
            credits,
        });
    } catch (error) {
        next(error);
    }
};

