import dotenv from 'dotenv';
dotenv.config();

export const config = {
    port: process.env.PORT || 3001,
    ai: {
        activeProvider: 'falai',
        falKey: process.env.FAL_KEY,
        geminiKey: process.env.GEMINI_API_KEY,
    },
    db: {
        host: process.env.DB_HOST || 'localhost',
        port: parseInt(process.env.DB_PORT) || 5432,
        user: process.env.DB_USER || 'postgres',
        password: process.env.DB_PASSWORD || '',
        name: process.env.DB_NAME || 'jewelleryai',
    },
    aws: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
        region: process.env.AWS_REGION || 'ap-south-1',
        bucket: process.env.ASSETS_BUCKET,
    },
    jwt: {
        secret: process.env.JWT_SECRET || 'default_jwt_secret_change_me',
    },
    google: {
        clientId: process.env.CLIENT_ID,
    },
};

// Validate FAL_KEY is present
if (!config.ai.falKey) {
    console.error('❌ CRITICAL: FAL_KEY is missing in .env file');
    console.error('   Add your Fal.ai API key: FAL_KEY=your-key-here');
    process.exit(1);
}

// Warn if Gemini key is missing (non-fatal — fal.ai still works)
if (!config.ai.geminiKey) {
    console.warn('⚠️  WARNING: GEMINI_API_KEY is not set — /api/analyze and /api/generate-model endpoints will be unavailable.');
}
