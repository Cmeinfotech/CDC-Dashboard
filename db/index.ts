import { drizzle, type MySql2Database } from "drizzle-orm/mysql2";
import { createPool } from "mysql2/promise";
import { mysqlConnectionOptions } from "../services/mysqlConnection.mjs";
import * as schema from "./schema";

let database: MySql2Database<typeof schema> | undefined;

export const isDatabaseConfigured = () => Boolean(
  // An empty password is valid for the local XAMPP development root account.
  // Check that the variable exists rather than requiring a truthy value.
  process.env.DB_HOST && process.env.DB_USER && process.env.DB_PASSWORD !== undefined && process.env.DB_NAME,
);

export function getDb(): MySql2Database<typeof schema> {
  if (database) return database;
  const pool = createPool({
    ...mysqlConnectionOptions(),
    waitForConnections: true,
    connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 10),
  });
  database = drizzle({ client: pool, schema, mode: "default" });
  return database;
}
