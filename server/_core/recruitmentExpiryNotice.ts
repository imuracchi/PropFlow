import mysql, { type RowDataPacket, type ResultSetHeader } from "mysql2/promise";
import { sendMail } from "./mail";
import { PUBLIC_SITE_URL } from "./publicUrl";
const escape = (text: string) => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export function expiryNoticeHtml(request: { id: number; title: string; expiresAt: Date }) {
  const date = request.expiresAt.toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });
  return `<div style="font-family:sans-serif;max-width:640px;margin:auto"><h2>物件募集の掲載期限が近づいています</h2><p>次の募集は、掲載期限まで残り7日以内となりました。</p><p><strong>${escape(request.title)}</strong></p><p>掲載期限：${escape(date)}（日本時間）</p><p>募集状況をご確認ください。募集が終了している場合は、PropFlowから「募集終了」の操作をお願いします。</p><p><a href="${PUBLIC_SITE_URL}/v2/property-search?requestId=${request.id}">募集内容を確認する</a></p><p>このメールは募集の掲載期限についてのご案内です。</p></div>`;
}
let running = false;
export async function sendRecruitmentExpiryNotices(now = new Date()) {
  if (running) return { skipped: true, sent: 0 };
  running = true;
  let conn: mysql.Connection | undefined;
  let sent = 0;
  try {
    conn = await mysql.createConnection(process.env.DATABASE_URL!);
    const until = new Date(now.getTime() + 7 * 86400000);
    const [rows] = await conn.execute<RowDataPacket[]>(`SELECT r.id, r.title, r.expiresAt, u.email
      FROM property_search_requests r INNER JOIN users u ON u.id = r.userId
      LEFT JOIN recruitment_expiry_notices n ON n.requestId = r.id AND n.expiresAt = r.expiresAt
      WHERE r.status IN ('active','negotiating') AND r.adminHidden = 0
        AND r.publishedAt IS NOT NULL AND r.expiresAt > ? AND r.expiresAt <= ?
        AND u.status = 'active' AND u.email <> '' AND n.requestId IS NULL
      ORDER BY r.expiresAt LIMIT 100`, [now, until]);
    for (const row of rows) {
      const [claim] = await conn.execute<ResultSetHeader>(`INSERT IGNORE INTO recruitment_expiry_notices
        (requestId, expiresAt, status, attemptedAt) SELECT r.id, r.expiresAt, 'sending', UTC_TIMESTAMP()
        FROM property_search_requests r WHERE r.id = ? AND r.expiresAt = ?
          AND r.status IN ('active','negotiating') AND r.adminHidden = 0 AND r.expiresAt > ?`, [row.id, row.expiresAt, now]);
      if (!claim.affectedRows) continue;
      // Keep the claim on ambiguous failure/crash: never resend automatically.
      const accepted = await sendMail(row.email, "【PropFlow】物件募集の掲載期限が近づいています", expiryNoticeHtml({ id: row.id, title: row.title, expiresAt: new Date(row.expiresAt) })).catch(() => false);
      await conn.execute("UPDATE recruitment_expiry_notices SET status = ? WHERE requestId = ? AND expiresAt = ?", [accepted ? "sent" : "failed", row.id, row.expiresAt]);
      if (accepted) sent++;
    }
    return { skipped: false, sent };
  } finally { await conn?.end(); running = false; }
}
