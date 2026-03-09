import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

/**
 * Required auth middleware — rejects unauthenticated requests
 */
export const protect = (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return next(new AppError('Not authenticated. Please log in.', 401));
        }

        const token = authHeader.split(' ')[1];
        const decoded = jwt.verify(token, config.jwt.secret);
        req.user = { id: decoded.id, email: decoded.email };
        next();
    } catch (error) {
        return next(new AppError('Invalid or expired token. Please log in again.', 401));
    }
};

/**
 * Optional auth middleware — attaches user if token present, but doesn't reject
 */
export const optionalAuth = (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;
        if (authHeader && authHeader.startsWith('Bearer ')) {
            const token = authHeader.split(' ')[1];
            const decoded = jwt.verify(token, config.jwt.secret);
            req.user = { id: decoded.id, email: decoded.email };
        }
    } catch (error) {
        // Token invalid — just continue without user
    }
    next();
};
