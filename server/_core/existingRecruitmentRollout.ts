import type { Connection, ResultSetHeader } from "mysql2/promise";
import { PUBLIC_RECRUITMENT_CONSENT_VERSION } from "../../shared/publicRecruitment";

const ROLLOUT = "public-recruitment-existing-2026-12-22-v1";
type ConnectionLike = Pick<Connection, "execute" | "beginTransaction" | "commit" | "rollback">;

/** One operator-authorized rollout, not a claim that each member personally opted in. */
export async function publishExistingRecruitmentsOnce(conn: ConnectionLike) {
  await conn.execute(`CREATE TABLE IF NOT EXISTS feature_rollouts (
    name varchar(128) PRIMARY KEY, appliedAt datetime NOT NULL
  ) ENGINE=InnoDB`);
  await conn.beginTransaction();
  try {
    const [claim] = await conn.execute<ResultSetHeader>(
      "INSERT IGNORE INTO feature_rollouts (name, appliedAt) VALUES (?, UTC_TIMESTAMP())", [ROLLOUT]
    );
    if (!claim.affectedRows) { await conn.commit(); return { applied: false, updated: 0 }; }
    const [updated] = await conn.execute<ResultSetHeader>(`UPDATE property_search_requests r
      INNER JOIN users u ON u.id = r.userId
      SET r.publicListingConsent = 1, r.publicListingSource = 'operator-rollout',
          r.publicListingConsentVersion = ?, r.publicListingConsentedAt = NULL
      WHERE r.publicListingConsent = 0 AND r.publicListingConsentVersion IS NULL
        AND r.status IN ('active', 'negotiating') AND r.adminHidden = 0
        AND r.expiresAt > UTC_TIMESTAMP() AND u.status = 'active' AND u.verified = 1`,
      [PUBLIC_RECRUITMENT_CONSENT_VERSION]);
    await conn.commit();
    return { applied: true, updated: updated.affectedRows };
  } catch (error) {
    await conn.rollback();
    throw error;
  }
}
