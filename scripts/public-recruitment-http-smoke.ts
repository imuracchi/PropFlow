/** Real Express wildcard routing against built static assets; no database or external services. */
import assert from "node:assert/strict";
import express from "express";
import { createServer } from "node:http";
process.env.NODE_ENV = "development";
process.env.DATABASE_URL = "";
const { serveStatic } = await import("../server/_core/vite");
const app = express();
serveStatic(app);
const server = createServer(app);
await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
try {
  const origin = `http://127.0.0.1:${(server.address() as any).port}`;
  for (const path of ["/public/recruitments", "/public/recruitments?source=sns", "/public/recruitments/2147483647"]) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const html = await response.text();
    assert.ok(html.includes("物件をお探しの方がいます｜PropFlow"));
    assert.ok(html.includes('property="og:title"'));
    console.log(`PASS: ${path} has anonymous metadata and no-store after real Express mounting`);
  }
} finally {
  server.closeAllConnections();
  await new Promise<void>(resolve => server.close(() => resolve()));
}
