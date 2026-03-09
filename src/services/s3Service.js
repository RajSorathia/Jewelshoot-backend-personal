import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { config } from '../config/env.js';
import { logger } from '../utils/logger.js';
import crypto from 'crypto';

const s3Client = new S3Client({
    region: config.aws.region,
    credentials: {
        accessKeyId: config.aws.accessKeyId,
        secretAccessKey: config.aws.secretAccessKey,
    },
});

/**
 * Uploads a base64 encoded image to AWS S3
 * @param {string} base64Data - The base64 image data (can include data URI prefix)
 * @param {string} username - The username to organize folders
 * @returns {Promise<string>} The public URL of the uploaded image
 */
export const uploadBase64ImageToS3 = async (base64Data, username) => {
    try {
        if (!config.aws.bucket || !config.aws.accessKeyId || !config.aws.secretAccessKey) {
            throw new Error('S3 Configuration is incomplete in environment variables');
        }

        // Clean up the base64 string if it contains prefix
        const base64Clean = base64Data.replace(/^data:image\/\w+;base64,/, '');
        const buffer = Buffer.from(base64Clean, 'base64');

        // Generate filename and path
        const timestamp = Date.now();
        const uuid = crypto.randomUUID();
        const dateString = new Date().toISOString().split('T')[0]; // YYYY-MM-DD

        // Sanitize username for S3 key (remove spaces, special chars)
        const sanitizedUsername = username.replace(/[^a-zA-Z0-9_\-]/g, '');

        const fileName = `${timestamp}-${uuid.substring(0, 8)}.png`;
        const s3Key = `JewelShoot/${sanitizedUsername}/${dateString}/${fileName}`;

        const command = new PutObjectCommand({
            Bucket: config.aws.bucket,
            Key: s3Key,
            Body: buffer,
            ContentType: 'image/png',
        });

        await s3Client.send(command);

        // Construct the S3 URL
        const s3Url = `https://${config.aws.bucket}.s3.${config.aws.region}.amazonaws.com/${s3Key}`;

        logger.info(`[S3] Successfully uploaded image to ${s3Url}`);
        return s3Url;
    } catch (error) {
        logger.error(`[S3] Failed to upload image: ${error.message}`);
        throw error;
    }
};
