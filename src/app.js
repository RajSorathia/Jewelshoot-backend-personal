import express from 'express';
import cors from 'cors';
import aiRoutes from './routes/aiRoutes.js';
import authRoutes from './routes/authRoutes.js';
import historyRoutes from './routes/historyRoutes.js';
import billingRoutes from './routes/billingRoutes.js';
import { AppError } from './utils/AppError.js';
import { logger } from './utils/logger.js';

const app = express();

// Middleware
// Multi-origin CORS support for local development
app.use(cors({
    origin: '*', // Allow all for troubleshooting, can restrict later
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept'],
    credentials: true
}));
app.use(express.json({ limit: '50mb' })); // Increased limit for high-res images

// Routes
app.use('/api/auth', authRoutes);
app.use('/api', aiRoutes);
app.use('/api', historyRoutes);
app.use('/api', billingRoutes);

// 404 Handler
app.all('*', (req, res, next) => {
    next(new AppError(`Can't find ${req.originalUrl} on this server!`, 404));
});

// Global Error Handler
app.use((err, req, res, next) => {
    err.statusCode = err.statusCode || 500;
    err.status = err.status || 'error';

    logger.error(err.message, { stack: err.stack });

    res.status(err.statusCode).json({
        status: err.status,
        message: err.message,
        ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
    });
});

export default app;
