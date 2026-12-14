import fs from 'node:fs/promises';
import { parseEnv } from 'node:util';
import mysql from 'mysql2/promise';
import { mysqlConnectionOptions } from '../services/mysqlConnection.mjs';

const envFile = await fs.readFile('.env', 'utf8').catch(error => {
  if (error.code === 'ENOENT') return '';
  throw error;
});
const env = { ...parseEnv(envFile), ...process.env };
const connection = await mysql.createConnection(mysqlConnectionOptions(env));
try {
  const [uploads] = await connection.execute('SELECT id, report_type AS reportType, valid_count AS validRows FROM uploads WHERE user_id = ? ORDER BY report_type', [env.CDC_DATA_OWNER_ID || 'dashboard::cdc']);
  const snapshots = [];
  for (const upload of uploads) {
    const [count] = await connection.execute('SELECT COUNT(*) AS rowCount FROM snapshot_rows WHERE upload_id = ?', [upload.id]);
    snapshots.push({ reportType: upload.reportType, rowCount: count[0].rowCount });
  }
  console.log(JSON.stringify({ uploads: uploads.map(({ id, ...upload }) => upload), snapshots }));
} finally { await connection.end(); }
