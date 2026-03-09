import { getPool } from './src/config/database.js';
import fs from 'fs';

getPool().query('SELECT id, generated_image FROM generation_history ORDER BY created_at DESC LIMIT 5')
    .then(res => {
        const out = res.rows.map(r => `${r.id}: ${r.generated_image}`).join('\n');
        fs.writeFileSync('db_out.txt', out);
        process.exit(0);
    })
    .catch(err => {
        console.error(err);
        process.exit(1);
    });
