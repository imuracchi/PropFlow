import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import type { User } from "../../drizzle/schema";
import { getAuthenticatedMember } from "./memberSession";
import * as db from "../db";

export type TrpcContext = {
  req: CreateExpressContextOptions["req"];
  res: CreateExpressContextOptions["res"];
  user: User | null;
};

export async function createContext(
  opts: CreateExpressContextOptions
): Promise<TrpcContext> {
  let user: User | null = null;

  user = await getAuthenticatedMember(opts.req);
  if (user) {
    const lastActiveAt = user.lastActiveAt?.getTime() ?? 0;
    if (Date.now() - lastActiveAt >= 5 * 60 * 1000) await db.updateLastActiveAt(user.id);
  }

  return {
    req: opts.req,
    res: opts.res,
    user,
  };
}
