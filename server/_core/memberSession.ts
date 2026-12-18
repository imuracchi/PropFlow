import type { Express, Request, RequestHandler } from "express";
import type { User } from "../../drizzle/schema";
import { getUserById } from "../db";
import { getSessionCookie, verifySessionToken } from "./auth";

/** The same account, status and revocation checks for tRPC and binary file routes. */
export async function getAuthenticatedMember(req: Request): Promise<User | null> {
  const cookie = getSessionCookie(req);
  const session = cookie ? await verifySessionToken(cookie) : null;
  if (!session) return null;
  const user = await getUserById(session.userId);
  if (!user || user.status !== "active" || user.openId !== session.openId ||
      (user.sessionVersion ?? 0) !== session.sessionVersion) return null;
  return user;
}

export const requireActiveMember: RequestHandler = async (req, res, next) => {
  try {
    const user = await getAuthenticatedMember(req);
    if (!user) { res.status(401).end(); return; }
    res.locals.member = user;
    res.setHeader("Cache-Control", "private, no-store");
    next();
  } catch {
    res.status(503).end();
  }
};

export const memberFileRoutes = [
  "/api/dm-attachments/:attachmentId",
  "/api/files/raw/:fileId",
  "/api/properties/:propertyId/files.zip",
] as const;

export function registerMemberFileProtection(app: Express) {
  for (const path of memberFileRoutes) app.get(path, requireActiveMember);
  app.post("/api/generate-pdf", requireActiveMember);
}
