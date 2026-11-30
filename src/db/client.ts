import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";

if (typeof window !== "undefined") {
  throw new Error(
    "Database client is strictly server-only and cannot execute in a browser."
  );
}

let cachedDb: ReturnType<typeof drizzle<typeof schema>> | null = null;

export function isDatabaseConfigured(): boolean {
  return Boolean(
    process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0
  );
}

/**
 * Returns the server-only Drizzle client backed by Neon's stateless HTTP driver
 * (~58 ms RPC latency, no WebSocket framing overhead; paired with bounded/chunked queries).
 */
export function getDb() {
  if (typeof window !== "undefined") {
    throw new Error("Database access is forbidden from client contexts.");
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not configured.");
  }
  if (!cachedDb) {
    const sqlClient = neon(url);
    cachedDb = drizzle(sqlClient, { schema });
  }
  return cachedDb;
}
