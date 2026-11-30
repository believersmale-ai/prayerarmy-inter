import mysql from 'mysql2/promise';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';

// Host-provided variables take precedence over local file values.
try {
  loadEnvFile(fileURLToPath(new URL('./.env.local', import.meta.url)));
} catch (error) {
  if (error.code !== 'ENOENT') throw new Error('Unable to load private environment configuration', { cause: error });
}

const db = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  timezone: 'Z',
  supportBigNumbers: true,
  bigNumberStrings: true,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

db.on('connection', connection => connection.query("SET time_zone = '+00:00'"));

export default db;
