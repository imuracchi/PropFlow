import type { Connection, ResultSetHeader } from "mysql2/promise";
import { PUBLIC_RECRUITMENT_CONSENT_VERSION } from "../../shared/publicRecruitment";
type ConnectionLike = Pick<Connection, "execute" | "beginTransaction" | "commit" | "rollback">;
export async function extendRecruitmentsOnce(conn: ConnectionLike) {
  await conn.beginTransaction();
  try {
    const [claim] = await conn.execute<ResultSetHeader>("INSERT IGNORE INTO feature_rollouts (name, appliedAt) VALUES (?, UTC_TIMESTAMP())", ["recruitment-extend-1-2-2026-12-22-v1"]);
    if (!claim.affectedRows) { await conn.commit(); return { applied: false, updated: 0 }; }
    const [result] = await conn.execute<ResultSetHeader>(`UPDATE property_search_requests
      SET expiresAt = DATE_ADD(expiresAt, INTERVAL 1 MONTH)
      WHERE status IN ('active', 'negotiating') AND (
        (id = 1 AND userId = 110 AND expiresAt = '2026-12-05 13:21:37') OR
        (id = 2 AND userId = 118 AND expiresAt = '2026-12-11 09:00:06'))`);
    // These two existing requests were omitted from the previously authorized
    // anonymous rollout solely because of their former expiration dates.
    await conn.execute(`UPDATE property_search_requests r INNER JOIN users u ON u.id = r.userId
      SET r.publicListingConsent = 1, r.publicListingSource = 'operator-rollout',
          r.publicListingConsentVersion = ?, r.publicListingConsentedAt = NULL
      WHERE r.id IN (1,2) AND r.publicListingConsent = 0 AND r.publicListingConsentVersion IS NULL
        AND r.status IN ('active','negotiating') AND r.adminHidden = 0 AND r.expiresAt > UTC_TIMESTAMP()
        AND u.status = 'active' AND u.verified = 1`, [PUBLIC_RECRUITMENT_CONSENT_VERSION]);
    await conn.commit();
    return { applied: true, updated: result.affectedRows };
  } catch (error) { await conn.rollback(); throw error; }
}
