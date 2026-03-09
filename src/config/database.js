import pg from 'pg';
import { config } from './env.js';
import { logger } from '../utils/logger.js';

const { Pool } = pg;

// Pool for the jewelleryai database (used by the app)
let pool;

function getPool() {
    if (!pool) {
        pool = new Pool({
            host: config.db.host,
            port: config.db.port,
            user: config.db.user,
            password: config.db.password,
            database: config.db.name,
        });
    }
    return pool;
}

/**
 * Initialize the database:
 * 1. Create the jewelleryai database if it doesn't exist
 * 2. Create all required tables
 */
export async function initDatabase() {
    // Step 1: Try connecting directly to the database first (it may already exist)
    const testPool = new Pool({
        host: config.db.host,
        port: config.db.port,
        user: config.db.user,
        password: config.db.password,
        database: config.db.name,
    });

    let dbExists = false;
    try {
        await testPool.query('SELECT 1');
        dbExists = true;
        logger.info(`✅ Database "${config.db.name}" already exists`);
    } catch (err) {
        // Database doesn't exist yet — need to create it
        if (err.code === '3D000') {
            logger.info(`Database "${config.db.name}" does not exist, creating...`);
        } else {
            logger.error('Database connection error:', err.message);
            throw err;
        }
    } finally {
        await testPool.end();
    }

    // If the database doesn't exist, create it
    if (!dbExists) {
        const adminPool = new Pool({
            host: config.db.host,
            port: config.db.port,
            user: config.db.user,
            password: config.db.password,
            database: 'postgres',
        });

        try {
            await adminPool.query(`CREATE DATABASE "${config.db.name}" TEMPLATE template0`);
            logger.info(`✅ Database "${config.db.name}" created successfully`);
        } catch (error) {
            if (error.message.includes('already exists')) {
                logger.info(`✅ Database "${config.db.name}" already exists`);
            } else {
                logger.error('Failed to create database:', error.message);
                logger.error('💡 TIP: If this is a template collation issue, create the database manually:');
                logger.error(`   CREATE DATABASE ${config.db.name};`);
                throw error;
            }
        } finally {
            await adminPool.end();
        }
    }

    // Step 2: Connect to our database and create tables
    const appPool = getPool();

    try {
        await appPool.query(`
            CREATE TABLE IF NOT EXISTS users (
                id SERIAL PRIMARY KEY,
                name VARCHAR(100) NOT NULL,
                email VARCHAR(255) UNIQUE NOT NULL,
                password_hash VARCHAR(255) NOT NULL,
                credits INTEGER DEFAULT 20,
                created_at TIMESTAMPTZ DEFAULT NOW(),
                updated_at TIMESTAMPTZ DEFAULT NOW()
            )
        `);
        // Ensure default is set to 20 even if table already existed
        await appPool.query('ALTER TABLE users ALTER COLUMN credits SET DEFAULT 20');

        await appPool.query(`
            CREATE TABLE IF NOT EXISTS generation_history (
                id SERIAL PRIMARY KEY,
                user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
                original_image TEXT NOT NULL,
                generated_image TEXT NOT NULL,
                product_type VARCHAR(50) NOT NULL,
                photoshoot_type VARCHAR(100) NOT NULL,
                status VARCHAR(20) DEFAULT 'completed',
                created_at TIMESTAMPTZ DEFAULT NOW()
            )
        `);

        // Create index for fast lookups
        await appPool.query(`
            CREATE INDEX IF NOT EXISTS idx_generation_history_user_id 
            ON generation_history(user_id)
        `);

        logger.info('✅ All tables created / verified successfully');
    } catch (error) {
        logger.error('Failed to create tables:', error.message);
        throw error;
    }
}

export { getPool };
