/** Fictional fixtures and intercepted APIs only. No production access, email or SNS posting. */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { preview } from "vite";
import puppeteer from "puppeteer";
const app = await preview({ preview: { host: "127.0.0.1", port: 0, open: false } });
const origin = `http://127.0.0.1:${(app.httpServer.address() as any).port}`;
const executablePath = [process.env.PUPPETEER_EXECUTABLE_PATH, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"].find(p => p && existsSync(p));
const browser = await puppeteer.launch({ headless: true, executablePath });
const fixture = { id: 42, title: "東京都の土地を探しています", areas: ["東京都"], propertyTypes: ["土地"], minPrice: 30000000, maxPrice: 100000000, minArea: 100, maxArea: null };
let mode: "visible" | "withdrawn" | "error" = "visible";
let member = false;
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000 });
  await page.setRequestInterception(true);
  page.on("request", request => {
    const url = new URL(request.url());
    if (request.url().startsWith(origin + "/api/trpc/")) {
      const paths = url.pathname.split("/api/trpc/")[1].split(",");
      const replies = paths.map(path => {
        if (path.startsWith("propertySearch.public") && mode === "error") return { error: { json: { message: "Unavailable", code: -32603, data: { code: "INTERNAL_SERVER_ERROR", httpStatus: 500 } } } };
        let data: any = [];
        if (path === "auth.me") data = member ? { id: 7, role: "user", name: "架空会員", company: "架空会社", verified: 1, termsAgreedVersion: "2026-08-25" } : null;
        if (path === "propertySearch.publicList") data = mode === "withdrawn" ? [] : [fixture];
        if (path === "propertySearch.publicDetail") data = mode === "withdrawn" ? null : fixture;
        if (path === "property.previousWeekSummary") data = { count: 0 };
        if (/unread|Count|count/.test(path)) data = 0;
        return { result: { data: { json: data } } };
      });
      void request.respond({ status: 200, contentType: "application/json", body: JSON.stringify(url.searchParams.has("batch") ? replies : replies[0]) });
    } else if (request.url().startsWith(origin) || request.url().startsWith("data:") || request.url().startsWith("blob:")) void request.continue();
    else void request.abort();
  });
  await page.goto(origin + "/public/recruitments/42");
  await page.waitForFunction(() => document.body.innerText.includes("東京都の土地を探しています"));
  const href = await page.$eval('a[href*="requestId=42"]', el => el.getAttribute("href"));
  assert.equal(href, "/v2/property-search?requestId=42");
  let copied = "";
  await page.exposeFunction("captureRecruitment", (value: string) => { copied = value; });
  await page.evaluate("Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async function(text) { return window.captureRecruitment(text); } } })");
  await page.evaluate(() => (Array.from(document.querySelectorAll("button")).find(b => b.textContent?.includes("SNS用の紹介文とURLをコピー")))?.click());
  await page.waitForFunction(() => document.body.innerText.includes("紹介文とURLをコピーしました"));

  assert.ok(copied.includes("https://propflow.jp/public/recruitments/42"));
  assert.ok(!copied.includes("架空"));
  console.log("PASS: anonymous detail, login destination and SNS copy");
  await page.setViewport({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
  await page.screenshot({ path: resolve("../outputs/public-recruitment-mobile.png"), fullPage: true });
  await page.evaluate("Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async function() { throw new Error('denied'); } } })");
  await page.evaluate(() => (Array.from(document.querySelectorAll("button")).find(b => b.textContent?.includes("紹介文とURL")))?.click());
  await page.waitForSelector('textarea[aria-label="SNS用紹介文"]');
  assert.ok((await page.$eval('textarea[aria-label="SNS用紹介文"]', el => (el as HTMLTextAreaElement).value)).includes("https://propflow.jp/public/recruitments/42"));
  console.log("PASS: clipboard refusal offers a manual-copy fallback");
  mode = "withdrawn";
  await page.reload();
  await page.waitForFunction(() => document.body.innerText.includes("この募集は一般公開されていないか、募集が終了しています。"));
  assert.equal(await page.$('a[href*="requestId=42"]'), null);
  console.log("PASS: withdrawn link exposes no details or proposal action");
  await page.goto(origin + "/public/recruitments");
  await page.waitForFunction(() => document.body.innerText.includes("現在、一般公開中の募集はありません。"));
  console.log("PASS: empty public list");
  mode = "error"; await page.reload();
  await page.waitForFunction(() => document.body.innerText.includes("募集情報を取得できませんでした。"));
  console.log("PASS: public API failure is disclosed");
  mode = "visible"; await page.goto(origin + "/");
  await page.waitForFunction(() => document.body.innerText.includes("物件をお探しの方がいます") && document.body.innerText.includes("東京都の土地を探しています"));
  console.log("PASS: public section appears on login page");
  member = true;
  await page.setViewport({ width: 1440, height: 1000 });
  await page.goto(origin + "/v2/property-search");
  await page.waitForFunction(() => Array.from(document.querySelectorAll("button")).some(b => b.offsetParent && b.textContent?.trim() === "物件を募集する"));
  await page.evaluate(() => (Array.from(document.querySelectorAll("button")).find(b => b.offsetParent && b.textContent?.trim() === "物件を募集する"))?.click());
  await page.waitForFunction(() => document.body.innerText.includes("手動で入力"));
  await page.evaluate(() => (Array.from(document.querySelectorAll("button")).find(b => b.textContent?.includes("手動で入力")))?.click());
  await page.waitForFunction(() => document.body.innerText.includes("募集条件の概要を非ログインページに掲載する"));
  assert.equal(await page.evaluate(() => (Array.from(document.querySelectorAll("label")).find(label => label.textContent?.includes("募集条件の概要を非ログインページに掲載する"))?.querySelector("input") as HTMLInputElement)?.checked), false);
  console.log("PASS: general-public consent is separate and defaults OFF");
} finally {
  await browser.close();
  await new Promise<void>(done => app.httpServer.close(() => done()));
}
