import assert from "node:assert/strict";
import test from "node:test";
import catalogHandler from "./api/catalog.js";
import playHandler from "./api/play.js";
import resourceHandler from "./api/resource.js";
import { officialResourceUrl } from "./lib/official-proxy.js";

function responseRecorder() {
  return {
    statusCode: 200,
    headers: new Map(),
    body: null,
    setHeader(name, value) { this.headers.set(name.toLowerCase(), String(value)); },
    end(body) { this.body = Buffer.from(body ?? ""); },
  };
}

test("Vercel resource proxy accepts official API assets from primary and cover CDN origins", () => {
  assert.equal(
    officialResourceUrl("https://ai-passport.folotoy.cn/api/media/cover.webp").href,
    "https://ai-passport.folotoy.cn/api/media/cover.webp",
  );
  assert.equal(
    officialResourceUrl("https://cdn-passport.folotoy.cn/api/media/plays/demo.webp").href,
    "https://cdn-passport.folotoy.cn/api/media/plays/demo.webp",
  );
  assert.throws(() => officialResourceUrl("https://example.com/api/firmware.bin"), /Only official/);
  assert.throws(() => officialResourceUrl("https://ai-passport.folotoy.cn/plays/281/"), /Only official/);
  assert.throws(() => officialResourceUrl("https://cdn-passport.folotoy.cn/other/file.bin"), /Only official/);
});

test("Vercel Play function maps an official detail URL to the public API", async () => {
  const originalFetch = globalThis.fetch;
  let requested = "";
  globalThis.fetch = async (target) => {
    requested = String(target);
    const body = new TextEncoder().encode('{"projectId":"281"}');
    return {
      ok: true,
      status: 200,
      url: requested,
      headers: new Headers({ "content-type": "application/json" }),
      arrayBuffer: async () => body.buffer,
    };
  };
  try {
    const response = responseRecorder();
    await playHandler({
      method: "GET",
      url: "/api/play?url=https%3A%2F%2Fai-passport.folotoy.cn%2Fplays%2F281%2F",
      headers: { host: "preview.vercel.app" },
    }, response);
    assert.equal(requested, "https://ai-passport.folotoy.cn/api/plays/id/281");
    assert.equal(response.statusCode, 200);
    assert.match(response.headers.get("cache-control"), /s-maxage=60/);
    assert.equal(response.body.toString(), '{"projectId":"281"}');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Vercel catalog function forwards normalized title and category filters", async () => {
  const originalFetch = globalThis.fetch;
  let requested = "";
  globalThis.fetch = async (target) => {
    requested = String(target);
    const body = new TextEncoder().encode('{"ok":true,"plays":[],"pagination":{"total":0,"hasMore":false}}');
    return {
      ok: true,
      status: 200,
      url: requested,
      headers: new Headers({ "content-type": "application/json" }),
      arrayBuffer: async () => body.buffer,
    };
  };
  try {
    const response = responseRecorder();
    await catalogHandler({
      method: "GET",
      url: "/api/catalog?q=flag&category=games&limit=12&offset=0&url=https%3A%2F%2Fexample.com",
      headers: { host: "preview.vercel.app" },
    }, response);
    assert.equal(
      requested,
      "https://ai-passport.folotoy.cn/api/plays?tag=&bootstrap=false&q=flag&category=games&sort=relevance&period=all&limit=12&offset=0",
    );
    assert.equal(response.statusCode, 200);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Vercel resource function fails closed for an external target", async () => {
  const response = responseRecorder();
  await resourceHandler({
    method: "GET",
    url: "/api/resource?url=https%3A%2F%2Fexample.com%2Ffirmware.bin",
    headers: { host: "preview.vercel.app" },
  }, response);
  assert.equal(response.statusCode, 400);
  assert.match(response.body.toString(), /Only official/);
});

test("Vercel Play function returns actionable Chinese prompts without fetching", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error("fetch must not run");
  };
  try {
    const sourceResponse = responseRecorder();
    await playHandler({
      method: "GET",
      url: "/api/play?url=https%3A%2F%2Fexample.com%2Fplays%2F281%2F",
      headers: { host: "preview.vercel.app" },
    }, sourceResponse);
    assert.equal(sourceResponse.statusCode, 400);
    const sourceError = JSON.parse(sourceResponse.body.toString()).error;
    assert.match(sourceError, /仅支持官方/);
    assert.match(sourceError, /ai-passport\.folotoy\.cn/);
    assert.match(sourceError, /本地文件/);

    const pathResponse = responseRecorder();
    await playHandler({
      method: "GET",
      url: "/api/play?url=https%3A%2F%2Fai-passport.folotoy.cn%2F",
      headers: { host: "preview.vercel.app" },
    }, pathResponse);
    assert.equal(pathResponse.statusCode, 400);
    assert.match(JSON.parse(pathResponse.body.toString()).error, /玩法详情页/);
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Vercel functions reject non-GET methods", async () => {
  const response = responseRecorder();
  await playHandler({ method: "POST", url: "/api/play", headers: { host: "preview.vercel.app" } }, response);
  assert.equal(response.statusCode, 405);
  assert.equal(response.headers.get("allow"), "GET");
  const catalogResponse = responseRecorder();
  await catalogHandler({ method: "POST", url: "/api/catalog", headers: { host: "preview.vercel.app" } }, catalogResponse);
  assert.equal(catalogResponse.statusCode, 405);
});

test("Vercel resource proxy accepts firmware redirects to the official CDN", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    url: "https://s.folotoy.cn/firmwares/sha256/abc123def456.bin",
    headers: new Headers({ "content-type": "application/octet-stream" }),
    arrayBuffer: async () => new Uint8Array([0xe9, 0x01, 0x02]).buffer,
  });
  try {
    const response = responseRecorder();
    await resourceHandler({
      method: "GET",
      url: "/api/resource?url=https%3A%2F%2Fai-passport.folotoy.cn%2Fapi%2Fdownload%2Fcommunity%2Fdemo",
      headers: { host: "preview.vercel.app" },
    }, response);
    assert.equal(response.statusCode, 200);
    assert.deepEqual([...response.body], [0xe9, 0x01, 0x02]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Vercel resource proxy accepts cover images from the official cover CDN", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (target) => ({
    ok: true,
    status: 200,
    url: String(target),
    headers: new Headers({ "content-type": "image/webp" }),
    arrayBuffer: async () => new Uint8Array([0x52, 0x49, 0x46, 0x46]).buffer,
  });
  try {
    const response = responseRecorder();
    await resourceHandler({
      method: "GET",
      url: "/api/resource?url=https%3A%2F%2Fcdn-passport.folotoy.cn%2Fapi%2Fmedia%2Fplays%2Fdemo.webp",
      headers: { host: "preview.vercel.app" },
    }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers.get("content-type"), "image/webp");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Vercel resource proxy rejects firmware CDN redirects for non-download requests", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    url: "https://s.folotoy.cn/firmwares/sha256/malicious.bin",
    headers: new Headers(),
    arrayBuffer: async () => new Uint8Array().buffer,
  });
  try {
    const response = responseRecorder();
    await resourceHandler({
      method: "GET",
      url: "/api/resource?url=https%3A%2F%2Fai-passport.folotoy.cn%2Fapi%2Fplays",
      headers: { host: "preview.vercel.app" },
    }, response);
    assert.equal(response.statusCode, 400);
    assert.match(response.body.toString(), /redirected outside/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
