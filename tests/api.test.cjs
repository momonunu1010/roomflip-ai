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

const pro = require("@/app/api/pro-consult/route");
const frames = [0, 1].map(timestampSec => ({ timestampSec, ...jpeg }));
const tour = { mode: "video-tour", language: "en", roomType: "studio", frames };
const voice = {
  mode: "voice", language: "ko", context: "refine",
  audioMimeType: "audio/webm", audioBase64: Buffer.from("1a45dfa300", "hex").toString("base64"),
};
const report = {
  "summary": "A light-filled studio with space for a clearer walk to the window.",
  "spatialDiagnosis": {
    "flowScore": 82,
    "lighting": "South-facing window lights the desk well.",
    "focalPointAdvice": "Place art above the headboard.",
    "layoutBottlenecks": [
      "Chair projects into the path."
    ]
  },
  "furnitureUpgrades": [
    {
      "area": "Window",
      "currentIssue": "The chair blocks the walk.",
      "recommendation": "Replace it with a stool that tucks under the desk.",
      "estimatedBudgetUsd": "$65–90"
    }
  ],
  "budgetPlan": {
    "starterUsd": "$100",
    "balancedUsd": "$450",
    "luxuryUsd": "$1,800",
    "topPriorityAction": "Clear the path to the window."
  },
  "recommendedStyleId": "hotel",
  "customRedesignPrompt": "Clear the window and add a cozy woven rug.",
  "bestFrameIndex": 1
};
const speech = {"transcript":"조명을 더 따뜻하게 해줘","refinedInstruction":"따뜻한 느낌의 조명을 추가해 주세요.","detectedLanguage":"ko"};
const geminiResult = value => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }] });
const openAIResult = value => Response.json({ output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(value) }] }] });

test("Pro validates modes, chronology, MIME, magic and byte limits before charging", async () => {
  let calls = 0;
  global.fetch = async () => { calls++; return geminiResult(report); };
  for (const body of [
    { ...tour, roomType: "unknown" }, { ...tour, frames: frames.slice(0, 1) },
    { ...tour, frames: [...frames].reverse() }, { ...tour, videoDurationSec: 31 },
    { ...tour, userGoal: "x".repeat(501) }, { ...tour, mode: "video" },
    { ...voice, audioMimeType: "audio/wav" }, { ...voice, context: "other" },
    { ...voice, language: "other" }, { ...voice, audioBase64: "abc%" },
    { ...voice, audioMimeType: "constructor" }, { ...voice, frames },
  ]) assert.equal((await pro.POST(req(body))).status, 400);
  const large = Buffer.alloc(1.5 * 1024 * 1024 + 1, 0xff);
  large[1] = 0xd8;
  const encoded = large.toString("base64");
  assert.equal((await pro.POST(req({ ...voice, audioBase64: encoded }))).status, 413);
  assert.equal((await pro.POST(req({ ...tour, frames: frames.map(f => ({ ...f, imageBase64: encoded })) }))).status, 413);
  assert.equal(calls, 0);
  assert.equal((await guard.getQuotaStatus(req({}))).freeRemaining, 2);
});

test("primary tour requests include ordered images and share a single quota with photos", async () => {
  process.env.OPENAI_API_KEY = randomBytes(8).toString("hex");
  global.fetch = async (url, options) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    const payload = JSON.parse(options.body);
    assert.equal(payload.text.format.strict, true);
    assert.equal(payload.store, false);
    assert.deepEqual(payload.input[0].content.map(p => p.type), ["input_text", "input_image", "input_text", "input_image"]);
    return openAIResult({ ...report, internal: "hidden" });
  };
  const result = await (await pro.POST(req(tour))).json();
  assert.deepEqual(result, { ...report, mode: "video-tour", remainingCredits: 1, engineTier: "pro-astra" });
  assert.equal((await guard.checkAndConsumeQuota(req({}))).remainingCredits, 0);
  assert.equal((await pro.POST(req(tour))).status, 402);
});

test("malformed primary output falls back once, both failures refund shared quota", async () => {
  process.env.OPENAI_API_KEY = randomBytes(8).toString("hex");
  process.env.MAX_DAILY_GLOBAL_FLIPS = "1";
  const calls = [];
  let valid = false;
  global.fetch = async (url, options) => {
    if (url.includes("openai")) {
      calls.push("primary");
      return openAIResult({ ...report, bestFrameIndex: 99 });
    }
    calls.push("secondary");
    assert.ok(options.headers["x-goog-api-key"] && !url.includes("?key"));
    assert.equal(JSON.parse(options.body).contents[0].parts.filter(p => p.inlineData).length, 2);
    return valid ? geminiResult(report) : new Response("private provider failure", { status: 500 });
  };
  const failed = await pro.POST(req(tour));
  assert.equal(failed.status, 502);
  assert.doesNotMatch(await failed.text(), /private provider failure/);
  assert.equal((await guard.getQuotaStatus(req({}))).freeRemaining, 2);
  valid = true;
  const result = await (await pro.POST(req(tour))).json();
  assert.equal(result.engineTier, "gemini-multimodal");
  assert.equal(result.remainingCredits, 1);
  assert.deepEqual(calls, ["primary", "secondary", "primary", "secondary"]);
  assert.equal((await pro.POST(req(voice))).status, 503);
});

test("voice supports primary audio, fallback and a separate refundable daily allowance", async () => {
  process.env.OPENAI_API_KEY = randomBytes(8).toString("hex");
  let fallback = false;
  global.fetch = async (url, options) => {
    const payload = JSON.parse(options.body);
    if (url.includes("openai")) {
      assert.equal(payload.input[0].content[0].type, "input_audio");
      return fallback ? new Response(null, { status: 415 }) : openAIResult(speech);
    }
    assert.equal(payload.contents[0].parts[1].inlineData.mimeType, "audio/webm");
    return geminiResult(speech);
  };
  assert.equal((await (await pro.POST(req(voice))).json()).engineTier, "pro-astra");
  fallback = true;
  assert.equal((await (await pro.POST(req(voice))).json()).refinedInstruction, speech.refinedInstruction);
  delete process.env.OPENAI_API_KEY;
  const working = global.fetch;
  global.fetch = async () => geminiResult({});
  assert.equal((await pro.POST(req(voice))).status, 502);
  global.fetch = working;
  for (let i = 0; i < 8; i++) assert.equal((await pro.POST(req(voice))).status, 200);
  assert.equal((await pro.POST(req(voice))).status, 429);
  assert.equal((await guard.getQuotaStatus(req({}))).freeRemaining, 2);
});

test("a failed paid tour restores pass credits and daily capacity", async () => {
  const jti = randomBytes(16).toString("hex");
  const pass = guard.signPass({ jti, plan: "starter", issuedAt: Date.now() });
  const cookie = guard.PASS_COOKIE_NAME + "=" + pass;
  await store.setPassCredits(jti, 1, 100);
  process.env.MAX_DAILY_GLOBAL_FLIPS = "1";
  global.fetch = async () => { throw new DOMException("timeout", "TimeoutError"); };
  assert.equal((await pro.POST(req(tour, undefined, cookie))).status, 502);
  assert.equal(await store.getPassCredits(jti), 1);
  global.fetch = async () => geminiResult(report);
  assert.equal((await pro.POST(req(tour, undefined, cookie))).status, 200);
  assert.equal(await store.getPassCredits(jti), 0);
});

test("KV alias uses authenticated REST commands and never falls back on a configured outage", async () => {
  process.env.KV_REST_API_URL = "https://store.invalid";
  process.env.KV_REST_API_TOKEN = randomBytes(12).toString("hex");
  const commands = [];
  global.fetch = async (url, options) => {
    assert.equal(url, process.env.KV_REST_API_URL);
    assert.ok(options.signal instanceof AbortSignal);
    assert.ok(options.headers.Authorization === "Bearer " + process.env.KV_REST_API_TOKEN);
    const args = JSON.parse(options.body);
    commands.push(args);
    return Response.json({ result: args[0] === "SET" ? "OK" : 1 });
  };
  assert.equal(await store.claimRedeemedKey("hash", 100), true);
  assert.deepEqual(commands[0], ["SET", "redeemed:hash", 1, "NX", "EX", 100]);
  await store.setPassCredits("pass", 2, 200);
  assert.deepEqual(commands[1], ["SET", "credits:pass", 2, "EX", 200]);
  assert.equal(await store.consumePassCredit("pass"), 1);
  assert.equal(commands[2][0], "EVAL");
  assert.equal(commands[2][3], "credits:pass");
  global.fetch = async () => new Response(null, { status: 503 });
  await assert.rejects(store.incrementCounter("key", 60));
  assert.equal(global.roomFlipStore, undefined);
});

test("production ignores dev bypass and honors trusted IP precedence", async () => {
  process.env.NODE_ENV = "production";
  process.env.DEV_UNLIMITED = "true";
  process.env.FREE_DAILY_LIMIT = "0";
  const request = req({});
  request.headers.set("x-forwarded-for", "192.0.2.3");
  assert.equal(guard.getClientIp(request), "192.0.2.1");
  request.headers.set("x-vercel-forwarded-for", "192.0.2.2");
  assert.equal(guard.getClientIp(request), "192.0.2.2");
  for (let i = 0; i < 2; i++) assert.equal((await guard.checkAndConsumeQuota(request)).allowed, true);
  assert.equal((await guard.checkAndConsumeQuota(request)).statusCode, 402);
  assert.equal((await redeem.POST(req({ licenseKey: "short" }))).status, 400);
  assert.equal((await redeem.POST(req({ licenseKey: "x".repeat(129) }))).status, 400);
  process.env.VIP_PASS_CODES = "too-short:60:2";
  assert.equal((await redeem.POST(req({ licenseKey: "too-short" }))).status, 400);
});

test("image generation keeps the key out of URLs and falls back to a preset when vision fails", async () => {
  let calls = 0;
  global.fetch = async (url, options) => {
    calls++;
    assert.ok(options.signal instanceof AbortSignal);
    assert.ok(options.headers["x-goog-api-key"] && !url.includes("?key"));
    if (calls > 1) return new Response(null, { status: 400 });
    return Response.json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: jpeg.mimeType, data: jpeg.imageBase64 } }] } }] });
  };
  const result = await (await transform.POST(req(jpeg))).json();
  assert.equal(result.mode, "live");
  assert.equal(result.remainingCredits, 1);
  assert.equal(result.analyzedFromImage, false);
  assert.ok(result.shoppingItems.length > 0);
  assert.equal(result.model, undefined);
  assert.equal(calls, 2);
});
