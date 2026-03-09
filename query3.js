import { getPool } from './src/config/database.js';

async function cleanup() {
    try {
        const result = await getPool().query(
            `DELETE FROM generation_history WHERE generated_image = 'https://visioninteractive.s3.ap-south-1.amazonaws.com/test.png'`
        );
        console.log(`Deleted ${result.rowCount} broken mock records.`);
    } catch (e) {
        console.error(e);
    } finally {
        process.exit(0);
    }
}
cleanup();
