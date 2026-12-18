import { isIP } from "node:net";
import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { sql } from "drizzle-orm";
import { getDb } from "../db";

type RequestSource = { headers?: Record<string, unknown>; ip?: string; socket?: { remoteAddress?: string } };
type Limit = { key: string; max: number; seconds: number };
const limit = (scope: string, identity: string, max: number, seconds: number): Limit => ({
  key: createHash("sha256").update(`${scope}:${identity}`).digest("hex"), max, seconds,
});

// Railway public HTTP ingress overwrites X-Real-IP. Private-network peers remain trusted infrastructure.
// Outside Railway, ignore caller-supplied forwarding headers. Do not assume a proxy hop count.
export function sourceAddress(req: RequestSource) {
  const realIp = req.headers?.["x-real-ip"];
  if (process.env.RAILWAY_PROJECT_ID && typeof realIp === "string" && isIP(realIp.trim())) return realIp.trim().replace(/^::ffff:/, "");
  return (req.ip || req.socket?.remoteAddress || "unknown").replace(/^::ffff:/, "");
}

export function abuseLimits(kind: "login" | "email" | "card" | "registration" | "memberMail", req: RequestSource, identity?: string): Limit[] {
  const ip = sourceAddress(req);
  const email = identity?.trim().toLowerCase();
  if (kind === "memberMail") return [limit("member-mail-ip", ip, 300, 3600), limit("member-mail-user", identity || "unknown", 120, 3600)];
  if (kind === "login") return [limit("login-ip", ip, 30, 900), ...(email ? [limit("login-account", email, 10, 900)] : [])];
  if (kind === "email") return [limit("email-ip", ip, 20, 3600), limit("email-global", "all", 500, 86400), ...(email ? [limit("email-recipient", email, 5, 3600)] : [])];
  if (kind === "registration") return [limit("registration-ip", ip, 5, 3600), ...(email ? [limit("registration-email", email, 3, 3600)] : [])];
  return [limit("card-ip", ip, 10, 3600), limit("card-global", "all", 500, 86400), ...(identity ? [limit("card-user", identity, 20, 86400)] : [])];
}

export async function enforceAbuseLimit(kind: Parameters<typeof abuseLimits>[0], req: RequestSource, identity?: string) {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "安全確認を行えません。時間をおいてお試しください。" });
  try {
    // One atomic transaction across all dimensions; shared across replicas and restarts.
    await db.transaction(async tx => {
      for (const item of abuseLimits(kind, req, identity).sort((a, b) => a.key.localeCompare(b.key))) {
        await tx.execute(sql`INSERT INTO abuse_rate_limits (bucketKey, hits, expiresAt)
          VALUES (${item.key}, 1, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ${item.seconds} SECOND))
          ON DUPLICATE KEY UPDATE
            hits = IF(expiresAt <= UTC_TIMESTAMP(), 1, hits + 1),
            expiresAt = IF(expiresAt <= UTC_TIMESTAMP(), DATE_ADD(UTC_TIMESTAMP(), INTERVAL ${item.seconds} SECOND), expiresAt)`);
        const [rows] = await tx.execute(sql`SELECT hits FROM abuse_rate_limits WHERE bucketKey = ${item.key} FOR UPDATE`);
        const hits = Number((rows as unknown as { hits: number }[])[0]?.hits);
        if (!Number.isFinite(hits) || hits < 1) throw new Error("Invalid rate limit counter");
        if (hits > item.max) {
          throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "利用回数が上限に達しました。時間をおいて再度お試しください。" });
        }
      }
    });
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    // A broken limiter must not silently allow paid AI calls or email sends.
    throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "安全確認を行えません。時間をおいてお試しください。" });
  }
}
