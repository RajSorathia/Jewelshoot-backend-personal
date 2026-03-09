import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { getPool } from '../config/database.js';
import { config } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { OAuth2Client } from 'google-auth-library';
import { INITIAL_CREDITS } from '../config/credits.js';

const client = new OAuth2Client(config.google.clientId);

const generateToken = (user) => {
    return jwt.sign(
        { id: user.id, email: user.email },
        config.jwt.secret,
        { expiresIn: '7d' }
    );
};

/**
 * POST /api/auth/signup
 */
export const signup = async (req, res, next) => {
    try {
        const { name, email, password } = req.body;

        if (!name || !email || !password) {
            return next(new AppError('Name, email, and password are required.', 400));
        }

        if (password.length < 6) {
            return next(new AppError('Password must be at least 6 characters.', 400));
        }

        const pool = getPool();

        // Check if email already exists
        const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
        if (existing.rows.length > 0) {
            return next(new AppError('An account with this email already exists.', 409));
        }

        // Hash password and create user
        const salt = await bcrypt.genSalt(12);
        const passwordHash = await bcrypt.hash(password, salt);

        const result = await pool.query(
            `INSERT INTO users (name, email, password_hash, credits) 
             VALUES ($1, $2, $3, $4) 
             RETURNING id, name, email, credits, created_at`,
            [name, email, passwordHash, INITIAL_CREDITS]
        );

        const user = result.rows[0];
        const token = generateToken(user);

        res.status(201).json({
            status: 'success',
            token,
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                credits: user.credits,
            },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * POST /api/auth/login
 */
export const login = async (req, res, next) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return next(new AppError('Email and password are required.', 400));
        }

        const pool = getPool();

        const result = await pool.query(
            'SELECT id, name, email, password_hash, credits FROM users WHERE email = $1',
            [email]
        );

        if (result.rows.length === 0) {
            return next(new AppError('Invalid email or password.', 401));
        }

        const user = result.rows[0];
        const isMatch = await bcrypt.compare(password, user.password_hash);

        if (!isMatch) {
            return next(new AppError('Invalid email or password.', 401));
        }

        const token = generateToken(user);

        res.status(200).json({
            status: 'success',
            token,
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                credits: user.credits,
            },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * GET /api/auth/me — Get current user (protected)
 */
export const getMe = async (req, res, next) => {
    try {
        const pool = getPool();
        const result = await pool.query(
            'SELECT id, name, email, credits, created_at FROM users WHERE id = $1',
            [req.user.id]
        );

        if (result.rows.length === 0) {
            return next(new AppError('User not found.', 404));
        }

        const user = result.rows[0];
        res.status(200).json({
            status: 'success',
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                credits: user.credits,
            },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * PUT /api/auth/me — Update current user (protected)
 */
export const updateMe = async (req, res, next) => {
    try {
        const { name, email } = req.body;

        if (!name || !email) {
            return next(new AppError('Name and email are required.', 400));
        }

        const pool = getPool();

        // Ensure email isn't already taken by another user
        const existing = await pool.query('SELECT id FROM users WHERE email = $1 AND id != $2', [email, req.user.id]);
        if (existing.rows.length > 0) {
            return next(new AppError('An account with this email already exists.', 409));
        }

        const result = await pool.query(
            'UPDATE users SET name = $1, email = $2 WHERE id = $3 RETURNING id, name, email, credits',
            [name, email, req.user.id]
        );

        if (result.rows.length === 0) {
            return next(new AppError('User not found.', 404));
        }

        const user = result.rows[0];
        res.status(200).json({
            status: 'success',
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                credits: user.credits,
            },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * POST /api/auth/google
 */
export const googleAuth = async (req, res, next) => {
    try {
        const { credential } = req.body;

        if (!credential) {
            return next(new AppError('Google token is required.', 400));
        }

        const ticket = await client.verifyIdToken({
            idToken: credential,
            audience: config.google.clientId,
        });

        const payload = ticket.getPayload();
        const { email, name } = payload;

        const pool = getPool();

        // Check if user exists
        const result = await pool.query(
            'SELECT id, name, email, credits FROM users WHERE email = $1',
            [email]
        );

        let user;

        if (result.rows.length === 0) {
            // User does not exist, create new user
            const randomPassword = Math.random().toString(36).slice(-10);
            const salt = await bcrypt.genSalt(10);
            const dummyHash = await bcrypt.hash(randomPassword, salt);

            const createReq = await pool.query(
                `INSERT INTO users (name, email, password_hash, credits) 
                 VALUES ($1, $2, $3, $4) 
                 RETURNING id, name, email, credits, created_at`,
                [name, email, dummyHash, INITIAL_CREDITS]
            );
            user = createReq.rows[0];
        } else {
            // User exists, login
            user = result.rows[0];
        }

        const token = generateToken(user);

        res.status(200).json({
            status: 'success',
            token,
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                credits: user.credits,
            },
        });

    } catch (error) {
        console.error('Google Auth Error:', error);
        return next(new AppError('Google authentication failed.', 401));
    }
};
