import assert from "node:assert/strict";
import test from "node:test";
import { onRequest as catalogHandler } from "./functions/api/catalog.js";
import { onRequest as playHandler } from "./functions/api/play.js";
import { onRequest as resourceHandler } from "./functions/api/resource.js";

function upstreamResponse(body, { status = 200, url, contentType = "application/octet-stream" } = {}) {
  const response = new Response(body, { status, headers: { "content-type": contentType } });
  Object.defineProperty(response, "url", { value: url });
  return response;
}

test("Cloudflare Play function maps an official detail URL to the public API", async () => {
  const originalFetch = globalThis.fetch;
  let requested = "";
  globalThis.fetch = async (target) => {
    requested = String(target);
    return upstreamResponse('{"projectId":"281"}', {
      url: requested,
      contentType: "application/json",
    });
  };
  try {
    const response = await playHandler({
      request: new Request(
        "https://cover-arts-launcher.pages.dev/api/play?url=https%3A%2F%2Fai-passport.folotoy.cn%2Fplays%2F281%2F",
      ),
    });
    assert.equal(requested, "https://ai-passport.folotoy.cn/api/plays/id/281");
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control"), /s-maxage=60/);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
    assert.equal(await response.text(), '{"projectId":"281"}');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Cloudflare Play function distinguishes source and path errors in Chinese", async () => {
  const sourceUrl = "https://cover-arts-launcher.pages.dev/api/play?url="
    + encodeURIComponent("https://example.com/plays/281/");
  const sourceResponse = await playHandler({ request: new Request(sourceUrl) });
  assert.equal(sourceResponse.status, 400);
  const sourceError = await sourceResponse.text();
  assert.match(sourceError, /仅支持官方/);
  assert.match(sourceError, /ai-passport\.folotoy\.cn/);
  assert.match(sourceError, /本地文件/);

  const pathUrl = "https://cover-arts-launcher.pages.dev/api/play?url="
    + encodeURIComponent("https://ai-passport.folotoy.cn/");
  const pathResponse = await playHandler({ request: new Request(pathUrl) });
  assert.equal(pathResponse.status, 400);
  assert.match(await pathResponse.text(), /玩法详情页/);
});

test("Cloudflare catalog function forwards only normalized title and category filters", async () => {
  const originalFetch = globalThis.fetch;
  let requested = "";
  globalThis.fetch = async (target) => {
    requested = String(target);
    return upstreamResponse('{"ok":true,"plays":[],"pagination":{"total":0,"hasMore":false}}', {
      url: requested,
      contentType: "application/json",
    });
  };
  try {
    const response = await catalogHandler({
      request: new Request(
        "https://cover-arts-launcher.pages.dev/api/catalog?q=flag&category=games&limit=12&offset=0&url=https://example.com",
      ),
    });
    assert.equal(
      requested,
      "https://ai-passport.folotoy.cn/api/plays?tag=&bootstrap=false&q=flag&category=games&sort=relevance&period=all&limit=12&offset=0",
    );
    assert.equal(response.status, 200);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Cloudflare catalog function rejects unsupported categories", async () => {
  const response = await catalogHandler({
    request: new Request("https://cover-arts-launcher.pages.dev/api/catalog?category=external"),
  });
  assert.equal(response.status, 400);
  assert.match(await response.text(), /category/i);
});

test("Cloudflare resource function returns official API assets byte-for-byte", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (target) => upstreamResponse(new Uint8Array([1, 2, 3]), {
    url: String(target),
    contentType: "application/octet-stream",
  });
  try {
    const response = await resourceHandler({
      request: new Request(
        "https://cover-arts-launcher.pages.dev/api/resource?url=https%3A%2F%2Fai-passport.folotoy.cn%2Fapi%2Ffirmware.bin",
      ),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), new Uint8Array([1, 2, 3]));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Cloudflare resource function fails closed for an external target", async () => {
  const response = await resourceHandler({
    request: new Request(
      "https://cover-arts-launcher.pages.dev/api/resource?url=https%3A%2F%2Fexample.com%2Ffirmware.bin",
    ),
  });
  assert.equal(response.status, 400);
  assert.match(await response.text(), /Only official/);
});

test("Cloudflare proxy rejects an upstream redirect outside the official origin", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => upstreamResponse("redirected", {
    url: "https://example.com/api/firmware.bin",
  });
  try {
    const response = await resourceHandler({
      request: new Request(
        "https://cover-arts-launcher.pages.dev/api/resource?url=https%3A%2F%2Fai-passport.folotoy.cn%2Fapi%2Ffirmware.bin",
      ),
    });
    assert.equal(response.status, 400);
    assert.match(await response.text(), /redirected outside/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Cloudflare resource function accepts firmware redirects to the official CDN", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => upstreamResponse(new Uint8Array([0xe9, 0x01, 0x02]), {
    url: "https://s.folotoy.cn/firmwares/sha256/abc123def456.bin",
    contentType: "application/octet-stream",
  });
  try {
    const response = await resourceHandler({
      request: new Request(
        "https://cover-arts-launcher.pages.dev/api/resource?url=https%3A%2F%2Fai-passport.folotoy.cn%2Fapi%2Fdownload%2Fcommunity%2Fdemo",
      ),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), new Uint8Array([0xe9, 0x01, 0x02]));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Cloudflare resource function accepts cover images from the official cover CDN", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (target) => upstreamResponse(new Uint8Array([0x52, 0x49, 0x46, 0x46]), {
    url: String(target),
    contentType: "image/webp",
  });
  try {
    const response = await resourceHandler({
      request: new Request(
        "https://cover-arts-launcher.pages.dev/api/resource?url=https%3A%2F%2Fcdn-passport.folotoy.cn%2Fapi%2Fmedia%2Fplays%2Fdemo.webp",
      ),
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/webp");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Cloudflare resource function rejects cover CDN paths outside /api/media/", async () => {
  const response = await resourceHandler({
    request: new Request(
      "https://cover-arts-launcher.pages.dev/api/resource?url=https%3A%2F%2Fcdn-passport.folotoy.cn%2Fother%2Fmalicious.bin",
    ),
  });
  assert.equal(response.status, 400);
  assert.match(await response.text(), /Only official/);
});

test("Cloudflare resource function rejects firmware CDN redirects for non-download requests", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => upstreamResponse("redirected", {
    url: "https://s.folotoy.cn/firmwares/sha256/malicious.bin",
  });
  try {
    const response = await resourceHandler({
      request: new Request(
        "https://cover-arts-launcher.pages.dev/api/resource?url=https%3A%2F%2Fai-passport.folotoy.cn%2Fapi%2Fplays",
      ),
    });
    assert.equal(response.status, 400);
    assert.match(await response.text(), /redirected outside/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Cloudflare functions preserve upstream failure status", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (target) => upstreamResponse("missing", {
    status: 404,
    url: String(target),
  });
  try {
    const response = await resourceHandler({
      request: new Request(
        "https://cover-arts-launcher.pages.dev/api/resource?url=https%3A%2F%2Fai-passport.folotoy.cn%2Fapi%2Fmissing.bin",
      ),
    });
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: "Official service returned HTTP 404." });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Cloudflare functions reject non-GET methods", async () => {
  const response = await playHandler({
    request: new Request("https://cover-arts-launcher.pages.dev/api/play", { method: "POST" }),
  });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "GET");
  const catalogResponse = await catalogHandler({
    request: new Request("https://cover-arts-launcher.pages.dev/api/catalog", { method: "POST" }),
  });
  assert.equal(catalogResponse.status, 405);
});
