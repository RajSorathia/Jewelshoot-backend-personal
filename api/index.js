import app from '../src/app.js';
import { initDatabase } from '../src/config/database.js';
import { logger } from '../src/utils/logger.js';

// Run database migrations/ensure tables once per cold start.
const dbReady = initDatabase().catch((err) => {
    logger.error('Database init failed:', err);
    // Re-throw so the lambda fails fast rather than hanging.
    throw err;
});

/**
 * Vercel serverless entrypoint.
 * Express apps are functions, so we can export the app directly after
 * guaranteeing the database is ready.
 */
export default async function handler(req, res) {
    await dbReady;
    return app(req, res);
}
