import { Search, Send } from "lucide-react";
import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { publicRecruitmentSummary, recruitmentRange, recruitmentShareText, type PublicRecruitment } from "@shared/publicRecruitment";

export function RecruitmentShare({ item, publicPage = true, showText = false }: { item: PublicRecruitment; publicPage?: boolean; showText?: boolean }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(false);
  const text = recruitmentShareText(item, publicPage);
  return <div className="mt-4 border-t border-[#d7e0e9] pt-4">
    {showText && <><h3 className="mb-2 font-bold text-[#173f70]">SNS用紹介文</h3><textarea readOnly aria-label="SNS用紹介文" value={text} className="mb-3 min-h-64 w-full border border-[#d7e0e9] bg-white p-3 text-sm leading-6" /><p className="mb-3 text-xs text-[#65748a]">{publicPage ? "紹介文には一般公開ページのURLを付けています。" : "ページへの一般公開はOFFです。紹介文にはログインが必要な会員向けURLを付けています。"}</p></>}
    <button type="button" className="border border-[#173f70] px-4 py-2 text-sm font-bold text-[#173f70]" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setCopied(true); setError(false); }
      catch { setCopied(false); setError(true); }
    }}>{copied ? "紹介文とURLをコピーしました" : "SNS用の紹介文とURLをコピー"}</button>
    <p className="mt-2 text-xs text-[#65748a]">募集者の氏名・会社名・連絡先を含まない紹介文です。</p>
    {error && <div role="alert" className="mt-2"><p>自動コピーできませんでした。下の文章を選択してコピーしてください。</p>{!showText && <textarea readOnly aria-label="SNS用紹介文" value={text} className="mt-2 min-h-48 w-full border p-3 text-sm" />}</div>}
  </div>;
}

function RecruitmentCard({ item, detail = false }: { item: PublicRecruitment; detail?: boolean }) {
  return <article className="flex border border-[#ccd7e3] bg-white shadow-[0_2px_10px_rgba(23,63,112,.06)]">
    <div className="flex w-full flex-col p-4">
      <div className="flex items-center justify-between gap-3 text-[11px] font-bold"><span className="bg-[#edf3f8] px-2 py-1 text-[#315d8b]">募集中</span></div>
      <h3 className="mt-3 line-clamp-2 min-h-12 text-[16px] font-bold leading-6"><a href={`/public/recruitments/${item.id}`}>{item.title}</a></h3>
      <div className="mt-2 min-h-7 border-b border-[#e1e7ed] pb-2"><p className="text-xs text-[#65748a]">{item.areas.join("・") || "エリア概要の記載なし"}</p></div>
      <dl className="mt-3 space-y-2 text-[12px] leading-6 text-[#3f5269]">
        <div><dt className="text-[#65748a]">物件種別</dt><dd>{item.propertyTypes.join("・") || "売買物件"}</dd></div>
        <div><dt className="text-[#65748a]">予算</dt><dd>{recruitmentRange(item.minPrice, item.maxPrice, "円")}</dd></div>
        <div><dt className="text-[#65748a]">希望面積</dt><dd>{recruitmentRange(item.minArea, item.maxArea, "㎡")}</dd></div>
      </dl>
      <div className="mt-auto grid gap-2 pt-4">
        {!detail && <a href={`/public/recruitments/${item.id}`} className="flex h-11 items-center justify-center gap-2 bg-[#173f70] px-3 text-xs font-bold text-white"><Search size={16} />募集内容を見る</a>}
        <a href={`/v2/property-search?requestId=${item.id}`} className={detail ? "flex h-11 items-center justify-center gap-2 bg-[#173f70] px-3 text-xs font-bold text-white" : "flex h-11 items-center justify-center gap-2 border border-[#173f70] px-3 text-xs font-bold text-[#173f70]"}><Send size={16} />ログインして物件を提案</a>
      </div>
    </div>
  </article>;
}

export function PublicRecruitmentSection() {
  const query = trpc.propertySearch.publicList.useQuery(undefined, { staleTime: 0, retry: false, refetchInterval: 60_000 });
  return <section className="border-t border-[#d7e0e9] bg-[#f5f7fa] px-4 py-8 sm:px-7 lg:px-9">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><p className="text-[10px] font-bold tracking-[.18em] text-[#5d7797]">PROPERTY REQUESTS</p><h2 className="mt-1 text-xl font-bold sm:text-2xl">募集中の案件</h2><p className="mt-2 text-sm text-[#65748a]">物件をお探しの方がいます。希望条件に合う物件をご提案ください。</p></div>
      <a className="inline-flex h-11 items-center justify-center gap-2 bg-[#173f70] px-5 text-xs font-bold text-white shadow-sm transition hover:bg-[#0f3159]" href="/public/recruitments"><Search size={16} />募集中の案件をもっと見る</a>
    </div>
    {query.isLoading ? <p className="mt-6" role="status">募集中の内容を確認しています…</p> : query.isError ? <p className="mt-6" role="alert">募集情報を取得できませんでした。時間をおいてご確認ください。</p> : query.data?.length ? <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{query.data.slice(0, 3).map(item => <RecruitmentCard key={item.id} item={item} />)}</div> : <p className="mt-6 text-sm text-[#65748a]">現在、一般公開中の募集はありません。</p>}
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
    <main className="mx-auto max-w-6xl p-4 py-8 sm:p-8"><h1 className="text-2xl font-bold text-[#173f70]">物件をお探しの方がいます</h1><p className="mt-3 text-sm leading-7">一般公開中の購入・仕入れ条件の概要です。氏名・会社名・連絡先は表示しません。募集内容の確認はログイン不要です。物件の提案には会員登録とログインが必要です。</p>
      {id !== undefined && <a href="/public/recruitments" className="mt-4 inline-block text-sm underline">募集中の一覧へ</a>}
      {query.isLoading ? <p className="mt-8" role="status">読み込み中…</p> : query.isError ? <p className="mt-8" role="alert">募集情報を取得できませんでした。</p> : items.length ? <div className="mt-8 grid gap-5 md:grid-cols-2">{items.map(item => <RecruitmentCard key={item.id} item={item} detail={id !== undefined} />)}</div> : <p className="mt-8 border bg-white p-6">{id === undefined ? "現在、一般公開中の募集はありません。" : "この募集は一般公開されていないか、募集が終了しています。"}</p>}
    </main><footer className="flex justify-center gap-5 p-6 text-xs"><a href="/terms.html">利用規約</a><a href="/privacy.html">個人情報保護方針</a></footer>
  </div>;
}

export function MemberRecruitmentShare({ request }: { request: any }) {
  if (!["active", "negotiating"].includes(request.status) || request.adminHidden === 1 || new Date(request.expiresAt).getTime() <= Date.now()) return null;
  return <RecruitmentShare item={publicRecruitmentSummary(request)} publicPage={request.publicListingConsent === 1} showText />;
}
