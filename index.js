import app from './src/app.js';
import { config } from './src/config/env.js';
import { initDatabase } from './src/config/database.js';
import { logger } from './src/utils/logger.js';

const PORT = config.port;

// Initialize database before starting the server
(async () => {
    try {
        await initDatabase();
        logger.info('✅ Database initialized successfully');

        app.listen(PORT, () => {
            logger.info(`Server running on http://localhost:${PORT}`);
            logger.info(`Environment: ${process.env.NODE_ENV || 'development'}`);
        });
    } catch (error) {
        logger.error('❌ Failed to initialize database:', error.message);
        process.exit(1);
    }
})();
