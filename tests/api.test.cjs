// Run with node --test tests/api.test.cjs on Node 22.15+.
// Load the real route handlers with the project's TypeScript compiler and alias.
const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { registerHooks } = require("node:module");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { fileURLToPath } = require("node:url");
const { randomBytes } = require("node:crypto");
const ts = require("typescript");
const { NextRequest } = require("next/server");

registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("@/")) name = join(__dirname, "../src", name.slice(2));
    if (name.includes("\\src\\") || name.includes("/src/") || (name.startsWith(".") && context.parentURL?.endsWith(".ts"))) {
      if (!name.endsWith(".ts")) name += ".ts";
    }
    return next(name, context);
  },
  load(url, context, next) {
    if (!url.endsWith(".ts")) return next(url, context);
    const source = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
    }).outputText;
    return { shortCircuit: true, format: "commonjs", source };
  },
});

const guard = require("@/lib/guard");
const store = require("@/lib/store");
const redeem = require("@/app/api/redeem/route");
const transform = require("@/app/api/transform/route");
const jpeg = { imageBase64: "/9j/", mimeType: "image/jpeg" };
const req = (body, ip = "192.0.2.1", cookie = "") => new NextRequest("http://localhost/", {
  method: "POST", headers: { "content-type": "application/json", "x-real-ip": ip, cookie },
  body: JSON.stringify(body),
});
beforeEach(() => {
  delete global.roomFlipStore;
  for (const key of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_URL",
    "KV_REST_API_TOKEN", "POLAR_ORGANIZATION_ID", "LEMONSQUEEZY_STORE_ID",
    "LEMONSQUEEZY_PRODUCT_IDS", "VIP_PASS_CODES", "OPENAI_API_KEY", "FREE_DAILY_LIMIT",
    "MAX_DAILY_GLOBAL_FLIPS", "DEV_UNLIMITED"]) delete process.env[key];
  process.env.NODE_ENV = "test";
  process.env.SESSION_SECRET = randomBytes(32).toString("hex");
  process.env.GEMINI_API_KEY = randomBytes(8).toString("hex");
  global.fetch = async () => { throw Error("Unexpected external request"); };
});

test("production signing rejects placeholders, invalid passes and stale tokens", () => {
  process.env.NODE_ENV = "production";
  const pass = { jti: "a".repeat(32), plan: "creator", issuedAt: Date.now() };
  for (const change of [{ jti: "short" }, { plan: "other" }, { issuedAt: 0 }, { issuedAt: 1.1 }]) {
    assert.equal(guard.verifyPass(guard.signPass({ ...pass, ...change })), null);
  }
  for (const secret of ["", "short", "change-me-to-a-long-random-string"]) {
    process.env.SESSION_SECRET = secret;
    assert.throws(() => guard.signPass(pass));
  }
  for (const value of ["0", "-1", "1.2", "NaN", ""]) assert.equal(guard.positiveInt(value, 2), 2);
});

test("VIP caps survive parallel requests and a replayed cookie cannot reset credits", async () => {
  const licenseKey = randomBytes(10).toString("hex");
  process.env.VIP_PASS_CODES = licenseKey + ":2";
  const results = await Promise.all([1,2,3].map(() => redeem.POST(req({ licenseKey }))));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409, 409]);
  const cookie = results.find(r => r.ok).headers.get("set-cookie").split(";")[0];
  const request = req({}, "192.0.2.1", cookie);
  assert.equal((await redeem.POST(req({ licenseKey }, "192.0.2.1", cookie))).status, 409);
  const uses = await Promise.all([1,2,3].map(() => guard.checkAndConsumeQuota(request)));
  assert.equal(uses.filter(u => u.isPaid).length, 2);
  assert.equal((await guard.getQuotaStatus(request)).credits, 0);
  await guard.refundQuota(request, uses.find(u => u.isPaid));
  assert.equal((await guard.getQuotaStatus(request)).credits, 1);
  assert.equal(await store.decrementCounter("missing"), 0);
});

test("redemption throttles malformed keys and only activates allowed stores and products", async () => {
  const key = { licenseKey: randomBytes(16).toString("hex") };
  let calls = 0;
  global.fetch = async (url, options) => {
    calls++;
    assert.ok(url.endsWith("/activate"));
    assert.equal(options.body.get("instance_name"), "roomflip-web");
    return Response.json({ activated: true, meta: { store_id: 5, product_id: 7 } });
  };
  assert.equal((await redeem.POST(req(key))).status, 400);
  assert.equal(calls, 0);
  process.env.LEMONSQUEEZY_STORE_ID = "6";
  assert.equal((await redeem.POST(req(key))).status, 400);
  process.env.LEMONSQUEEZY_STORE_ID = "5";
  process.env.LEMONSQUEEZY_PRODUCT_IDS = "8";
  assert.equal((await redeem.POST(req(key))).status, 400);
  process.env.LEMONSQUEEZY_PRODUCT_IDS = "7,8";
  assert.equal((await redeem.POST(req(key))).status, 200);
  assert.equal((await redeem.POST(req(key))).status, 409);
  assert.equal((await redeem.POST(req({}))).status, 429);
  assert.equal(calls, 3);
});

test("only one Polar validation wins, and exhausted keys are rejected", async () => {
  process.env.POLAR_ORGANIZATION_ID = "test";
  let calls = 0;
  global.fetch = async (_, options) => {
    calls++;
    assert.equal(JSON.parse(options.body).increment_usage, 1);
    return Response.json({ status: "granted", limit_usage: 20, usage: calls === 1 ? 1 : 20 });
  };
  const results = await Promise.all(["license", "LICENSE", "License"].map(licenseKey => redeem.POST(req({ licenseKey }))));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409, 409]);
  assert.equal(calls, 1);
  assert.equal((await redeem.POST(req({ licenseKey: "second" }))).status, 400);
});

test("bad images are rejected before metering and upstream failure restores both counters", async () => {
  const request = req({}, "2001:db8:0:0:abcd::1");
  assert.equal(guard.getClientIp(request), guard.getClientIp(req({}, "2001:db8::ff")));
  for (const change of [{ mimeType: "text/html" }, { imageBase64: "bad" }, { roomType: 1 },
    { imageBase64: "YWJj" }, { customPrompt: "x".repeat(501) }, { originalBeforeBase64: 42 }]) {
    assert.equal((await transform.POST(req({ ...jpeg, ...change }))).status, 400);
  }
  process.env.MAX_DAILY_GLOBAL_FLIPS = "1";
  global.fetch = async () => Response.json({ candidates: [] });
  assert.equal((await transform.POST(req(jpeg))).status, 502);
  assert.equal((await guard.getQuotaStatus(req({}))).freeRemaining, 2);
  const quota = await guard.checkAndConsumeQuota(request);
  assert.equal(quota.allowed, true);
  assert.equal((await guard.checkAndConsumeQuota(req({}))).statusCode, 503);
  await guard.refundQuota(request, quota);
  assert.equal((await guard.checkAndConsumeQuota(req({}))).allowed, true);
});
