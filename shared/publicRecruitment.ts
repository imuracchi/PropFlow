import { extractJapanesePrefecture } from "./regionDiversification";

export const PUBLIC_RECRUITMENT_CONSENT_VERSION = "2026-12-22";
const TYPES = ["土地", "一棟マンション", "区分マンション", "一棟アパート", "戸建", "事務所ビル", "店舗", "倉庫"];
const REGIONS = ["全国", "エリア不問", "東京23区", "首都圏", "関東", "関西", "東海", "北関東", "東北", "北陸", "中国", "四国", "九州"];
type Source = { id: number; areas: unknown; propertyTypes: unknown; minPrice?: number | null; maxPrice?: number | null; minArea?: number | null; maxArea?: number | null };
const finite = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;

/** A strict allowlist: never return arbitrary titles, notes, addresses or member fields. */
export function publicRecruitmentSummary(row: Source) {
  const areas = [...new Set((Array.isArray(row.areas) ? row.areas : []).flatMap(value => {
    if (typeof value !== "string") return [];
    if (["一都三県", "1都3県"].some(alias => value.trim().startsWith(alias))) return ["首都圏"];
    const region = REGIONS.find(label => value.trim().startsWith(label));
    if (region) return [region];
    const prefecture = extractJapanesePrefecture(value);
    return prefecture === "その他" ? [] : [prefecture];
  }))].slice(0, 20);
  const propertyTypes = [...new Set((Array.isArray(row.propertyTypes) ? row.propertyTypes : []).filter(value => typeof value === "string" && TYPES.includes(value)))] as string[];
  return {
    id: row.id,
    title: `${areas.length ? `${areas.slice(0, 2).join("・")}の` : ""}${propertyTypes.slice(0, 2).join("・") || "売買物件"}`,
    areas, propertyTypes,
    minPrice: finite(row.minPrice), maxPrice: finite(row.maxPrice),
    minArea: finite(row.minArea), maxArea: finite(row.maxArea),
  };
}
export type PublicRecruitment = ReturnType<typeof publicRecruitmentSummary>;
export function isPublicRecruitmentEligible(row: { publicListingSource?: string; publicListingConsent: number; publicListingConsentVersion: string | null; publicListingConsentedAt: Date | null; status: string; adminHidden: number; expiresAt: Date; ownerStatus: string; ownerVerified: number }, now = new Date()) {
  return row.publicListingConsent === 1 && row.publicListingConsentVersion === PUBLIC_RECRUITMENT_CONSENT_VERSION && (row.publicListingSource === "operator-rollout" || ((row.publicListingSource ?? "member") === "member" && !!row.publicListingConsentedAt)) &&
    ["active", "negotiating"].includes(row.status) && row.adminHidden === 0 && row.expiresAt.getTime() > now.getTime() && row.ownerStatus === "active" && row.ownerVerified === 1;
}
export function recruitmentRange(min: number | null, max: number | null, unit: "円" | "㎡") {
  const format = (n: number) => unit === "円" ? `${(n / 10_000).toLocaleString("ja-JP")}万円` : `${n.toLocaleString("ja-JP")}㎡`;
  if (min == null && max == null) return "指定なし";
  return `${min == null ? "下限なし" : format(min)}〜${max == null ? "上限なし" : format(max)}`;
}
export function recruitmentShareText(row: PublicRecruitment, publicPage = true) {
  return ["【物件をお探しの方がいます】", row.title, `希望エリア：${row.areas.join("・") || "会員ページで確認"}`, `物件種別：${row.propertyTypes.join("・") || "売買物件"}`, `予算：${recruitmentRange(row.minPrice, row.maxPrice, "円")}`, `面積：${recruitmentRange(row.minArea, row.maxArea, "㎡")}`, "物件の提案には会員登録・ログインが必要です。", publicPage ? `https://propflow.jp/public/recruitments/${row.id}` : `https://propflow.jp/v2/property-search?requestId=${row.id}`].join("\n");
}
