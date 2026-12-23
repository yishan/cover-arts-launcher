import assert from "node:assert/strict";
import test from "node:test";
import {
  officialResourceUrl,
  fetchOfficial,
  officialResourceSha,
  OFFICIAL_FIRMWARE_CDN_ORIGIN,
  OFFICIAL_COVER_CDN_ORIGIN,
} from "./lib/official-proxy-core.js";
import { OFFICIAL_PLAY_ORIGIN } from "./play-source.js";

test("officialResourceUrl accepts official AI Passport /api/ resources", () => {
  const firmware = officialResourceUrl("https://ai-passport.folotoy.cn/api/download/community/meta-pass");
  assert.equal(firmware.href, "https://ai-passport.folotoy.cn/api/download/community/meta-pass");

  const cover = officialResourceUrl("https://ai-passport.folotoy.cn/api/media/plays/meta-pass.webp?v=1037-2");
  assert.equal(cover.href, "https://ai-passport.folotoy.cn/api/media/plays/meta-pass.webp?v=1037-2");

  const plays = officialResourceUrl("https://ai-passport.folotoy.cn/api/plays");
  assert.equal(plays.href, "https://ai-passport.folotoy.cn/api/plays");
});

test("officialResourceUrl accepts cover images from the official cover CDN origin", () => {
  const cover = officialResourceUrl("https://cdn-passport.folotoy.cn/api/media/plays/demo.webp");
  assert.equal(cover.href, "https://cdn-passport.folotoy.cn/api/media/plays/demo.webp");

  const coverVersioned = officialResourceUrl("https://cdn-passport.folotoy.cn/api/media/plays/demo.webp?v=123");
  assert.equal(coverVersioned.href, "https://cdn-passport.folotoy.cn/api/media/plays/demo.webp?v=123");
});

test("officialResourceUrl rejects cover CDN origin paths outside /api/media/", () => {
  assert.throws(
    () => officialResourceUrl("https://cdn-passport.folotoy.cn/api/download/firmware.bin"),
    /Only official/,
  );
  assert.throws(
    () => officialResourceUrl("https://cdn-passport.folotoy.cn/other/path"),
    /Only official/,
  );
});

test("officialResourceUrl rejects firmware CDN origin as direct input", () => {
  assert.throws(
    () => officialResourceUrl("https://s.folotoy.cn/firmwares/sha256/abc123.bin"),
    /Only official/,
  );
});

test("officialResourceUrl rejects external origins", () => {
  assert.throws(() => officialResourceUrl("https://example.com/api/firmware.bin"), /Only official/);
  assert.throws(() => officialResourceUrl("https://malicious.folotoy.cn/api/media/image.webp"), /Only official/);
  assert.throws(() => officialResourceUrl("https://ai-passport.folotoy.cn.evil.com/api/media/image.webp"), /Only official/);
});

test("officialResourceUrl rejects non-/api/ paths on the official origin", () => {
  assert.throws(() => officialResourceUrl("https://ai-passport.folotoy.cn/plays/281/"), /Only official/);
  assert.throws(() => officialResourceUrl("https://ai-passport.folotoy.cn/"), /Only official/);
});

test("fetchOfficial allows redirects to the firmware CDN for download requests", async () => {
  const target = new URL("https://ai-passport.folotoy.cn/api/download/community/demo");
  const firmwareCdnUrl = "https://s.folotoy.cn/firmwares/sha256/abc123def456.bin";
  const fetchMock = async () => ({
    ok: true,
    status: 200,
    url: firmwareCdnUrl,
    headers: new Headers({ "content-type": "application/octet-stream" }),
    arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
  });

  const response = await fetchOfficial(target, { fetchImpl: fetchMock });
  assert.equal(response.url, firmwareCdnUrl);
  assert.equal(response.ok, true);
});

test("fetchOfficial allows redirects to the cover CDN for media requests", async () => {
  const target = new URL("https://ai-passport.folotoy.cn/api/media/plays/demo.webp");
  const coverCdnUrl = "https://cdn-passport.folotoy.cn/api/media/plays/demo.webp";
  const fetchMock = async () => ({
    ok: true,
    status: 200,
    url: coverCdnUrl,
    headers: new Headers({ "content-type": "image/webp" }),
    arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
  });

  const response = await fetchOfficial(target, { fetchImpl: fetchMock });
  assert.equal(response.url, coverCdnUrl);
});

test("fetchOfficial rejects redirects to firmware CDN for non-download requests", async () => {
  const target = new URL("https://ai-passport.folotoy.cn/api/plays/281");
  const maliciousRedirect = "https://s.folotoy.cn/firmwares/sha256/malicious.bin";
  const fetchMock = async () => ({
    ok: true,
    status: 200,
    url: maliciousRedirect,
    headers: new Headers(),
    arrayBuffer: async () => new Uint8Array().buffer,
  });

  await assert.rejects(
    fetchOfficial(target, { fetchImpl: fetchMock }),
    /redirected outside the allowed origin/,
  );
});

test("fetchOfficial rejects redirects to firmware CDN non-/firmwares/ paths", async () => {
  const target = new URL("https://ai-passport.folotoy.cn/api/download/community/demo");
  const maliciousPath = "https://s.folotoy.cn/other/malicious.bin";
  const fetchMock = async () => ({
    ok: true,
    status: 200,
    url: maliciousPath,
    headers: new Headers(),
    arrayBuffer: async () => new Uint8Array().buffer,
  });

  await assert.rejects(
    fetchOfficial(target, { fetchImpl: fetchMock }),
    /redirected outside the allowed origin/,
  );
});

test("fetchOfficial rejects redirects to cover CDN non-/api/media/ paths", async () => {
  const target = new URL("https://ai-passport.folotoy.cn/api/media/plays/demo.webp");
  const maliciousPath = "https://cdn-passport.folotoy.cn/other/malicious.bin";
  const fetchMock = async () => ({
    ok: true,
    status: 200,
    url: maliciousPath,
    headers: new Headers(),
    arrayBuffer: async () => new Uint8Array().buffer,
  });

  await assert.rejects(
    fetchOfficial(target, { fetchImpl: fetchMock }),
    /redirected outside the allowed origin/,
  );
});

test("fetchOfficial rejects redirects to arbitrary external origins", async () => {
  const target = new URL("https://ai-passport.folotoy.cn/api/download/community/demo");
  const maliciousOrigin = "https://evil.com/firmwares/malicious.bin";
  const fetchMock = async () => ({
    ok: true,
    status: 200,
    url: maliciousOrigin,
    headers: new Headers(),
    arrayBuffer: async () => new Uint8Array().buffer,
  });

  await assert.rejects(
    fetchOfficial(target, { fetchImpl: fetchMock }),
    /redirected outside the allowed origin/,
  );
});

test("fetchOfficial rejects responses without a final URL", async () => {
  const target = new URL("https://ai-passport.folotoy.cn/api/download/community/demo");
  const fetchMock = async () => ({
    ok: true,
    status: 200,
    url: undefined,
    headers: new Headers(),
    arrayBuffer: async () => new Uint8Array().buffer,
  });

  await assert.rejects(
    fetchOfficial(target, { fetchImpl: fetchMock }),
    /did not expose its final URL/,
  );
});

test("officialResourceSha validates and normalizes SHA-256 hashes", () => {
  assert.equal(officialResourceSha(""), "");
  assert.equal(officialResourceSha(undefined), "");
  assert.equal(
    officialResourceSha("B4041F5A6CFDF2F7A191B40CA1C65C4263E4747134D10804CB5CD64B4B827FB4"),
    "b4041f5a6cfdf2f7a191b40ca1c65c4263e4747134d10804cb5cd64b4b827fb4",
  );
  assert.throws(() => officialResourceSha("not-a-sha"), /Invalid firmware SHA-256/);
  assert.throws(() => officialResourceSha("abc123"), /Invalid firmware SHA-256/);
});

test("CDN origin constants are correctly defined", () => {
  assert.equal(OFFICIAL_PLAY_ORIGIN, "https://ai-passport.folotoy.cn");
  assert.equal(OFFICIAL_FIRMWARE_CDN_ORIGIN, "https://s.folotoy.cn");
  assert.equal(OFFICIAL_COVER_CDN_ORIGIN, "https://cdn-passport.folotoy.cn");
});
