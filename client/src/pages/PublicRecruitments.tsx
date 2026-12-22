import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { publicRecruitmentSummary, recruitmentRange, recruitmentShareText, type PublicRecruitment } from "@shared/publicRecruitment";

export function RecruitmentShare({ item }: { item: PublicRecruitment }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(false);
  const text = recruitmentShareText(item);
  return <div className="mt-4 border-t border-[#d7e0e9] pt-4">
    <button type="button" className="border border-[#173f70] px-4 py-2 text-sm font-bold text-[#173f70]" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setCopied(true); setError(false); }
      catch { setCopied(false); setError(true); }
    }}>{copied ? "紹介文とURLをコピーしました" : "SNS用の紹介文とURLをコピー"}</button>
    <p className="mt-2 text-xs text-[#65748a]">募集者の氏名・会社名・連絡先を含まない紹介文です。</p>
    {error && <div role="alert" className="mt-2"><p>自動コピーできませんでした。下の文章を選択してコピーしてください。</p><textarea readOnly aria-label="SNS用紹介文" value={text} className="mt-2 min-h-48 w-full border p-3 text-sm" /></div>}
  </div>;
}

function RecruitmentCard({ item }: { item: PublicRecruitment }) {
  const loginPath = `/v2/property-search?requestId=${item.id}`;
  return <article className="border border-[#d7e0e9] bg-white p-5">
    <p className="text-xs font-bold text-[#287245]">募集中・募集者非表示</p>
    <h2 className="mt-2 text-lg font-bold text-[#173f70]"><a href={`/public/recruitments/${item.id}`}>{item.title}</a></h2>
    <dl className="mt-4 space-y-3 text-sm">
      <div><dt className="text-[#65748a]">希望エリア</dt><dd>{item.areas.join("・") || "会員ページで確認"}</dd></div>
      <div><dt className="text-[#65748a]">物件種別</dt><dd>{item.propertyTypes.join("・") || "売買物件"}</dd></div>
      <div><dt className="text-[#65748a]">予算</dt><dd>{recruitmentRange(item.minPrice, item.maxPrice, "円")}</dd></div>
      <div><dt className="text-[#65748a]">希望面積</dt><dd>{recruitmentRange(item.minArea, item.maxArea, "㎡")}</dd></div>
    </dl>
    <a href={loginPath} className="mt-5 flex min-h-11 items-center justify-center bg-[#173f70] px-3 text-sm font-bold text-white">ログインして詳細確認・物件を提案</a>
    <RecruitmentShare item={item} />
  </article>;
}

export function PublicRecruitmentSection() {
  const query = trpc.propertySearch.publicList.useQuery(undefined, { staleTime: 0, retry: false, refetchInterval: 60_000 });
  return <section className="border-t border-[#d7e0e9] bg-[#f5f7fa] px-4 py-8 sm:px-7 lg:px-9">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold text-[#173f70]">物件をお探しの方がいます</h2><p className="mt-2 text-sm text-[#65748a]">一般公開を許可した募集の概要をご紹介します。提案・問い合わせには会員登録とログインが必要です。</p></div><a className="text-sm font-bold text-[#173f70] underline" href="/public/recruitments">募集中の物件を見る</a></div>
    {query.isLoading ? <p className="mt-6" role="status">募集中の内容を確認しています…</p> : query.isError ? <p className="mt-6" role="alert">募集情報を取得できませんでした。時間をおいてご確認ください。</p> : query.data?.length ? <div className="mt-6 grid gap-4 md:grid-cols-3">{query.data.slice(0, 3).map(item => <RecruitmentCard key={item.id} item={item} />)}</div> : <p className="mt-6 text-sm text-[#65748a]">現在、一般公開中の募集はありません。</p>}
    <a className="mt-5 inline-block text-sm font-bold text-[#173f70] underline" href="/registration-request">物件を募集する（無料登録）</a>
  </section>;
}

export function PublicRecruitments({ id }: { id?: number }) {
  const list = trpc.propertySearch.publicList.useQuery(undefined, { enabled: id === undefined, staleTime: 0, retry: false, refetchInterval: 60_000 });
  const detail = trpc.propertySearch.publicDetail.useQuery({ id: id ?? 1 }, { enabled: id !== undefined, staleTime: 0, retry: false, refetchInterval: 60_000 });
  const query = id === undefined ? list : detail;
  const items = id === undefined ? list.data ?? [] : detail.data ? [detail.data] : [];
  return <div className="min-h-screen bg-[#f5f7fa] text-[#102d50]">
    <header className="border-b bg-white"><div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 p-4"><a href="/" className="mr-auto text-xl font-bold text-[#173f70]">PropFlow</a><a href="/public/properties" className="text-sm">公開物件</a><a href="/registration-request" className="bg-[#173f70] px-4 py-3 text-sm font-bold text-white">無料登録</a><a href="/v2/property-search" className="text-sm font-bold">会員ログイン</a></div></header>
    <main className="mx-auto max-w-6xl p-4 py-8 sm:p-8"><h1 className="text-2xl font-bold text-[#173f70]">物件をお探しの方がいます</h1><p className="mt-3 text-sm leading-7">募集者が一般公開を許可した購入・仕入れ条件の概要です。氏名・会社名・連絡先は表示しません。詳細確認・提案には会員登録とログインが必要です。</p>
      {id !== undefined && <a href="/public/recruitments" className="mt-4 inline-block text-sm underline">募集中の一覧へ</a>}
      {query.isLoading ? <p className="mt-8" role="status">読み込み中…</p> : query.isError ? <p className="mt-8" role="alert">募集情報を取得できませんでした。</p> : items.length ? <div className="mt-8 grid gap-5 md:grid-cols-2">{items.map(item => <RecruitmentCard key={item.id} item={item} />)}</div> : <p className="mt-8 border bg-white p-6">{id === undefined ? "現在、一般公開中の募集はありません。" : "この募集は一般公開されていないか、募集が終了しています。"}</p>}
    </main><footer className="flex justify-center gap-5 p-6 text-xs"><a href="/terms.html">利用規約</a><a href="/privacy.html">個人情報保護方針</a></footer>
  </div>;
}

export function MemberRecruitmentShare({ request }: { request: any }) {
  if (request.publicListingConsent !== 1 || !["active", "negotiating"].includes(request.status) || request.adminHidden === 1 || new Date(request.expiresAt).getTime() <= Date.now()) return <p className="mt-4 text-sm text-[#65748a]">SNSで共有するには、募集の編集画面で「募集条件の概要を非ログインページに掲載する」を許可してください。</p>;
  return <RecruitmentShare item={publicRecruitmentSummary(request)} />;
}
