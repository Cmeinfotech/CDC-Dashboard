export function mysqlConnectionOptions(env = process.env) {
  const { DB_HOST: host, DB_USER: user, DB_PASSWORD: password, DB_NAME: database } = env;
  if (!host || !user || password === undefined || !database) {
    throw new Error('MySQL is not configured. Set DB_HOST, DB_USER, DB_PASSWORD, and DB_NAME.');
  }
  if (env.NODE_ENV === 'production' && env.DB_ENCRYPTION_VERIFIED !== 'true') {
    throw new Error('Verify encrypted database volumes and backups before enabling production data access.');
  }
  const ca = env.DB_SSL_CA?.trim();
  if (env.NODE_ENV === 'production' && host !== 'localhost' && host !== '127.0.0.1' && !ca) {
    throw new Error('Remote production database connections require a trusted TLS CA.');
  }
  return {
    host, user, password, database,
    port: Number(env.DB_PORT || 3306),
    charset: 'utf8mb4',
    ...(ca ? { ssl: { ca: ca.replace(/\\n/g, '\n'), rejectUnauthorized: true, verifyIdentity: true } } : {}),
  };
}
