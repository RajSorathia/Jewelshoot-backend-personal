import { getPool } from './src/config/database.js';
import fs from 'fs';

getPool().query('SELECT id, generated_image, created_at FROM generation_history ORDER BY created_at DESC LIMIT 10')
    .then(res => {
        const out = res.rows.map(r => `${r.id}: ${r.generated_image} (${r.created_at})`).join('\n');
        fs.writeFileSync('db_out2.txt', out);
        process.exit(0);
    })
    .catch(err => {
        console.error(err);
        process.exit(1);
    });
