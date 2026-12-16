import { nanoid } from "nanoid";
import * as db from "../db";
import { hashPassword } from "./auth";
import { sendMail } from "./mail";
import { PUBLIC_SITE_URL } from "./publicUrl";

const escape = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

/** The same atomic account creation and welcome email for automatic and manual approval. */
export async function approveRegistration(id: number, reviewedBy?: number) {
  const manualRequest = reviewedBy ? await db.getRegistrationRequest(id) : null;
  const phoneDigits = (manualRequest?.phone ?? "").replace(/\D/g, "");
  const initialPassword =
    reviewedBy && phoneDigits.length >= 8 ? phoneDigits.slice(-8) : nanoid(16);
  const completed = await db.completeRegistrationAccount(
    id,
    { openId: nanoid(), passwordHash: await hashPassword(initialPassword) },
    reviewedBy
  );
  if (!completed)
    return {
      success: false,
      error: "申請は承認済みか、既に登録されているため処理できません",
    } as const;
  const { request, userId } = completed;
  const loginUrl = request.sourcePropertyId
    ? `${PUBLIC_SITE_URL}/?returnTo=${encodeURIComponent(`/v2/property/${request.sourcePropertyId}`)}`
    : `${PUBLIC_SITE_URL}/`;
  const emailSent = await sendMail(
    request.email,
    "【PropFlow】ご登録完了のお知らせ",
    `
<p>${escape(request.name)} 様</p>
<p>PropFlowへのご登録ありがとうございます。名刺と申請内容を確認し、アカウントを登録しました。</p>
<p>ログインURL：<a href="${loginUrl}">${loginUrl}</a><br>ログインID：${escape(request.email)}<br>初期パスワード：${escape(initialPassword)}</p>
${request.sourcePropertyId ? `<p>登録申請のきっかけとなった物件：PF-${request.sourcePropertyId}<br>上記URLからログインすると、該当物件を確認できます。</p>` : ""}
<p>パスワードはログイン後、マイページから変更できます。</p>
<p>個別物件のご質問は、物件詳細画面の「問い合わせる」から掲載企業へお送りください。1対1のやり取りです。</p>
<p>ご不明点は support@gspec.me、または公式LINEからご連絡ください。</p>
<p>PropFlowサポート 加藤</p>`,
    { replyTo: "support@gspec.me", bcc: "support@gspec.me" }
  ).catch(() => false);
  await db
    .logActivity(
      reviewedBy ?? userId,
      reviewedBy
        ? "approve_registration_request"
        : "auto_approve_registration_request",
      `申請ID:${id} を${reviewedBy ? "手動" : "名刺確認により自動"}承認。登録完了メール:${emailSent ? "成功" : "失敗"}`
    )
    .catch(() => {});
  return { success: true, emailSent } as const;
}
