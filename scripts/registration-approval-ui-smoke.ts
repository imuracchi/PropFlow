/** Built-UI smoke test with fictional OCR and registration responses; never contacts production. */
import { preview } from "vite";
import puppeteer from "puppeteer";
import { writeFile, unlink } from "node:fs/promises";
import { resolve } from "node:path";
const fixture = resolve("../outputs/registration-approval-ui-fixture.png");
await writeFile(
  fixture,
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZ1kAAAAASUVORK5CYII=",
    "base64"
  )
);
const app = await preview({
  preview: { host: "127.0.0.1", port: 0, open: false },
});
const origin = `http://127.0.0.1:${(app.httpServer.address() as { port: number }).port}`;
let browser: Awaited<ReturnType<typeof puppeteer.launch>> | undefined;
try {
  browser = await puppeteer.launch({
    headless: true,
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
  });
  for (const state of ["approved", "pending", "emailFailed"] as const) {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on("request", request => {
      if (request.url().startsWith(origin + "/api/trpc/")) {
        const url = new URL(request.url());
        const paths = url.pathname.split("/api/trpc/")[1].split(",");
        const results = paths.map(path => {
          let data: unknown = path === "auth.me" ? null : [];
          if (path === "auth.readBusinessCard")
            data = {
              success: true,
              data: {
                name: "架空 太郎",
                company: "架空テスト株式会社",
                email: "test@example.com",
              },
            };
          if (path === "registrationRequest.submit")
            data = {
              success: true,
              autoApproved: state !== "pending",
              emailSent: state === "approved",
            };
          return { result: { data: { json: data } } };
        });
        void request.respond({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            url.searchParams.has("batch") ? results : results[0]
          ),
        });
      } else if (
        request.url().startsWith(origin) ||
        request.url().startsWith("blob:") ||
        request.url().startsWith("data:")
      )
        void request.continue();
      else void request.abort();
    });
    await page.goto(origin + "/registration-request");
    await page.waitForSelector('input[type="file"]');
    await (await page.$('input[type="file"]'))!.uploadFile(fixture);
    await page.waitForFunction(() =>
      document.body.innerText.includes("名刺を確認できました")
    );
    await page.click('input[type="checkbox"]');
    await page.evaluate(() => {
      const button = Array.from(document.querySelectorAll("button")).find(
        button => button.textContent?.includes("名刺を送信する")
      );
      button?.click();
    });
    const expected =
      state === "pending" ? "申請を受け付けました" : "登録が完了しました";
    await page.waitForFunction(
      expected => document.querySelector("main h1")?.textContent === expected,
      {},
      expected
    );
    const text = await page.evaluate(() => document.body.innerText);
    if (
      state === "emailFailed" &&
      !text.includes("ご案内メールを送信できませんでした")
    )
      throw Error("Email failure was not disclosed");
    if (state === "pending" && !text.includes("運営が申請内容を確認します"))
      throw Error("Pending review was not disclosed");
    console.log(`PASS: ${state} registration result displayed accurately`);
    await page.close();
  }
} finally {
  await browser?.close();
  await new Promise<void>(done => app.httpServer.close(() => done()));
  await unlink(fixture);
}
