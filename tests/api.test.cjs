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
    "LEMONSQUEEZY_PRODUCT_IDS", "VIP_PASS_CODES", "OPENAI_API_KEY", "FREE_DAILY_LIMIT", "FREE_WINDOW_DAYS",
    "MAX_DAILY_GLOBAL_FLIPS", "MAX_DAILY_GLOBAL_FREE_FLIPS", "MAX_DAILY_GLOBAL_PAID_FLIPS",
    "MAX_DAILY_GLOBAL_VOICE", "FREE_DAILY_VOICE_LIMIT", "ALLOW_MEMORY_STORE", "OPENAI_PRO_MODEL", "DEV_UNLIMITED"]) delete process.env[key];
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
  const issued = await redeem.POST(req(key));
  assert.equal(issued.status, 200);
  const retry = await redeem.POST(req(key));
  assert.equal(retry.status, 200);
  assert.equal(retry.cookies.get(guard.PASS_COOKIE_NAME).value, issued.cookies.get(guard.PASS_COOKIE_NAME).value);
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
  assert.equal((await pro.POST(req(tour))).status, 503);
});

const wav = { ...voice, audioMimeType: "audio/wav", audioBase64: Buffer.from("RIFF0000WAVE").toString("base64") };
const mp3 = { ...voice, audioMimeType: "audio/mpeg", audioBase64: Buffer.from("ID3abc").toString("base64") };

test("native WAV and MP3 requests carry exact audio fields and a strict response schema", async () => {
  process.env.OPENAI_API_KEY = randomBytes(8).toString("hex");
  delete process.env.GEMINI_API_KEY;
  const calls = [];
  global.fetch = async (url, options) => {
    calls.push({ url, payload: JSON.parse(options.body) });
    return openAIResult(speech);
  };
  for (const input of [wav, mp3]) {
    assert.equal((await (await pro.POST(req(input))).json()).engineTier, "pro-astra");
    const { url, payload } = calls.at(-1);
    assert.equal(url, "https://api.openai.com/v1/responses");
    assert.equal(payload.text.format.strict, true);
    assert.deepEqual(payload.input[0].content, [{
      type: "input_audio", audio_url: `data:${input.audioMimeType};base64,${input.audioBase64}`,
    }]);
  }
  assert.equal(calls.length, 2);
});

test("native audio rejection uses multipart transcription, Whisper retry and structured text refinement", async () => {
  process.env.OPENAI_API_KEY = randomBytes(8).toString("hex");
  const calls = [];
  global.fetch = async (url, options) => {
    calls.push({ url, body: options.body, signal: options.signal });
    if (calls.length === 1) return new Response(null, { status: 415 });
    if (calls.length === 2) return new Response(null, { status: 500 });
    if (calls.length === 3) return Response.json({ text: speech.transcript });
    return openAIResult({ ...speech, suggestedStyleId: "hotel" });
  };
  const result = await (await pro.POST(req(wav))).json();
  assert.equal(result.engineTier, "pro-astra");
  assert.equal(result.suggestedStyleId, "hotel");
  assert.equal(calls.length, 4);
  for (const [i, model] of [[1, "gpt-4o-mini-transcribe"], [2, "whisper-1"]]) {
    const { url, body } = calls[i];
    assert.equal(url, "https://api.openai.com/v1/audio/transcriptions");
    assert.ok(body instanceof FormData);
    assert.equal(body.get("model"), model);
    assert.equal(body.get("file").type, "audio/wav");
    assert.equal(Buffer.from(await body.get("file").arrayBuffer()).toString("base64"), wav.audioBase64);
  }
  assert.equal(calls[3].url, "https://api.openai.com/v1/responses");
  const structure = JSON.parse(calls[3].body);
  assert.equal(structure.model, "gpt-6.3-astra");
  assert.deepEqual(structure.input[0].content, [{ type: "input_text", text: speech.transcript }]);
  assert.equal(calls[0].signal, calls[3].signal);
});

test("WebM, MP4 and Ogg take the transcription path directly", async () => {
  process.env.OPENAI_API_KEY = randomBytes(8).toString("hex");
  const calls = [];
  global.fetch = async (url, options) => {
    if (url.endsWith("/transcriptions")) {
      calls.push(options.body.get("file").type);
      return Response.json({ text: speech.transcript });
    }
    calls.push(JSON.parse(options.body).input[0].content[0].type);
    return openAIResult(speech);
  };
  for (const input of [
    voice,
    { ...voice, audioMimeType: "audio/mp4", audioBase64: Buffer.from("0000ftyp").toString("base64") },
    { ...voice, audioMimeType: "audio/ogg", audioBase64: Buffer.from("OggS").toString("base64") },
  ]) {
    assert.equal((await pro.POST(req(input))).status, 200);
    assert.deepEqual(calls.splice(0), [input.audioMimeType, "input_text"]);
  }
});

test("empty transcripts return 422 without another provider call and refund both counters", async () => {
  process.env.FREE_DAILY_VOICE_LIMIT = "1";
  process.env.MAX_DAILY_GLOBAL_VOICE = "1";
  process.env.OPENAI_API_KEY = randomBytes(8).toString("hex");
  const calls = [];
  global.fetch = async url => {
    calls.push(url);
    if (url.endsWith("/transcriptions")) return Response.json({ text: "" });
    const empty = { transcript: "  ", refinedInstruction: "" };
    return url.includes("openai") ? openAIResult(empty) : geminiResult(empty);
  };
  for (const input of [wav, voice, wav]) {
    if (calls.length === 2) delete process.env.OPENAI_API_KEY;
    const result = await pro.POST(req(input));
    assert.equal(result.status, 422);
    assert.match((await result.json()).error, /couldn't hear a clear design request/);
  }
  assert.equal(calls.length, 3);
  assert.ok(calls[2].includes("googleapis"));
  global.fetch = async () => geminiResult(speech);
  assert.equal((await pro.POST(req(wav))).status, 200);
  assert.equal((await pro.POST(req(wav))).status, 503);
});

test("Gemini fallback receives WAV, failed requests refund and free voice defaults to three per IP", async () => {
  process.env.OPENAI_API_KEY = randomBytes(8).toString("hex");
  const received = [];
  global.fetch = async (url, options) => {
    if (url.includes("openai")) return new Response(null, { status: 503 });
    received.push(JSON.parse(options.body).contents[0].parts[1].inlineData);
    return geminiResult(speech);
  };
  const result = await (await pro.POST(req(wav))).json();
  assert.equal(result.engineTier, "gemini-multimodal");
  assert.deepEqual(received, [{ mimeType: wav.audioMimeType, data: wav.audioBase64 }]);
  delete process.env.OPENAI_API_KEY;
  const working = global.fetch;
  global.fetch = async () => geminiResult({});
  assert.equal((await pro.POST(req(wav))).status, 502);
  global.fetch = working;
  for (let i = 0; i < 2; i++) assert.equal((await pro.POST(req(wav))).status, 200);
  assert.equal((await pro.POST(req(wav))).status, 429);
  assert.equal((await guard.getQuotaStatus(req({}))).freeRemaining, 2);
  process.env.FREE_DAILY_VOICE_LIMIT = "4";
  assert.equal((await pro.POST(req(wav))).status, 200);
  assert.equal((await pro.POST(req(wav))).status, 429);
});

test("free quota defaults to a 7-day rolling window and supports daily override", async () => {
  const r = req({}, "198.51.100.10");
  const initial = await guard.getQuotaStatus(r);
  assert.equal(initial.freeWindowDays, 7);
  assert.equal(initial.freeRemaining, 2);
  const q1 = await guard.checkAndConsumeQuota(r);
  assert.equal(q1.allowed, true);
  assert.equal(q1.counterKey, "free:w7:198.51.100.10");
  assert.equal((await guard.checkAndConsumeQuota(r)).allowed, true);
  const blocked = await guard.checkAndConsumeQuota(r);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.statusCode, 402);
  assert.match(blocked.reason, /2 free weekly flips/);

  // Explicit daily override keeps the daily bucket isolated
  process.env.FREE_WINDOW_DAYS = "1";
  const dailyStatus = await guard.getQuotaStatus(r);
  assert.equal(dailyStatus.freeWindowDays, 1);
  assert.equal(dailyStatus.freeRemaining, 2);
  const qDaily = await guard.checkAndConsumeQuota(r);
  assert.equal(qDaily.allowed, true);
  assert.match(qDaily.counterKey, /^free:\d{4}-\d{2}-\d{2}:198\.51\.100\.10$/);
});

test("a failed paid tour restores pass credits and daily capacity", async () => {
  const jti = randomBytes(16).toString("hex");
  const pass = guard.signPass({ jti, plan: "starter", issuedAt: Date.now() });
  const cookie = guard.PASS_COOKIE_NAME + "=" + pass;
  await store.setPassCredits(jti, 1, 100);
  process.env.MAX_DAILY_GLOBAL_PAID_FLIPS = "1";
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
  assert.equal(await store.claimRedeemedKey("hash", 100, "pending:id"), true);
  assert.deepEqual(commands[0], ["SET", "redeemed:hash", "pending:id", "NX", "EX", 100]);
  await store.setPassCredits("pass", 2, 200);
  assert.deepEqual(commands[1], ["SET", "credits:pass", 2, "NX", "EX", 200]);
  assert.equal(await store.consumePassCredit("pass"), 1);
  assert.equal(commands[2][0], "EVAL");
  assert.equal(commands[2][3], "credits:pass");
  global.fetch = async () => new Response(null, { status: 503 });
  await assert.rejects(store.incrementCounter("key", 60));
  assert.equal(global.roomFlipStore, undefined);
});

test("production ignores dev bypass and honors trusted IP precedence", async () => {
  process.env.NODE_ENV = "production";
  process.env.ALLOW_MEMORY_STORE = "true";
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
  assert.equal((await redeem.POST(req({ licenseKey: "too-short" }))).status, 503);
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

test("production requires Redis for metering and permits only non-paid preview use without it", async () => {
  process.env.NODE_ENV = "production";
  const key = { licenseKey: "example-key" };
  assert.equal((await redeem.GET(req({}))).status, 503);
  assert.equal((await redeem.POST(req(key))).status, 503);
  assert.equal((await transform.POST(req(jpeg))).status, 503);
  assert.equal((await pro.POST(req(tour))).status, 503);
  assert.equal(global.roomFlipStore, undefined);
  process.env.ALLOW_MEMORY_STORE = "true";
  assert.equal((await redeem.GET(req({}))).status, 200);
  assert.equal((await redeem.POST(req(key))).status, 503);
  process.env.UPSTASH_REDIS_REST_URL = "https://store.invalid";
  assert.equal((await redeem.GET(req({}))).status, 503);
});

test("independent global caps isolate paid, free and voice reservations and refunds", async () => {
  process.env.MAX_DAILY_GLOBAL_FREE_FLIPS = "1";
  process.env.MAX_DAILY_GLOBAL_PAID_FLIPS = "1";
  process.env.MAX_DAILY_GLOBAL_VOICE = "1";
  const jti = randomBytes(16).toString("hex");
  const cookie = guard.PASS_COOKIE_NAME + "=" + guard.signPass({ jti, plan: "creator", issuedAt: Date.now() });
  const paid = req({}, undefined, cookie);
  const free = req({});
  await store.setPassCredits(jti, 3, 100);
  const dictation = await guard.checkAndConsumeQuota(free, "voice");
  assert.match(dictation.globalKey, /^voice-global:/);
  assert.equal((await guard.checkAndConsumeQuota(free, "voice")).statusCode, 503);
  const photo = await guard.checkAndConsumeQuota(free);
  assert.match(photo.globalKey, /^flips-free:/);
  assert.equal((await guard.checkAndConsumeQuota(free, "video-tour")).statusCode, 503);
  const tourQuota = await guard.checkAndConsumeQuota(paid, "video-tour");
  assert.match(tourQuota.globalKey, /^flips-paid:/);
  assert.equal((await guard.checkAndConsumeQuota(paid)).statusCode, 503);
  assert.equal(await store.getPassCredits(jti), 2);
  await guard.refundQuota(paid, tourQuota);
  assert.equal(await store.getPassCredits(jti), 3);
  assert.equal(await store.getCounter(tourQuota.globalKey), 0);
  assert.equal(await store.getCounter(photo.globalKey), 1);
  assert.equal(await store.getCounter(dictation.globalKey), 1);
  await guard.refundQuota(free, dictation);
  assert.equal(await store.getCounter(dictation.globalKey), 0);
  assert.equal(await store.getCounter(dictation.counterKey), 0);
  assert.equal(await store.getCounter(photo.globalKey), 1);
});

test("retry after lost credit write reuses the verified license without replenishing a consumed pass", async t => {
  process.env.POLAR_ORGANIZATION_ID = "test";
  const key = { licenseKey: randomBytes(16).toString("hex") };
  let validations = 0;
  global.fetch = async () => {
    validations++;
    return Response.json({ status: "granted", limit_usage: 20, usage: 1 });
  };
  const write = store.setPassCredits;
  const grant = t.mock.method(store, "setPassCredits", async () => { throw new Error("Disconnected"); });
  assert.equal((await redeem.POST(req(key))).status, 503);
  const originalId = grant.mock.calls[0].arguments[0];
  grant.mock.restore();
  const retry = await redeem.POST(req(key));
  assert.equal(retry.status, 200);
  const token = retry.cookies.get(guard.PASS_COOKIE_NAME).value;
  assert.equal(guard.verifyPass(token).jti, originalId);
  assert.equal((await redeem.POST(req(key))).cookies.get(guard.PASS_COOKIE_NAME).value, token);
  assert.equal(await store.consumePassCredit(originalId), 19);
  assert.equal((await redeem.POST(req(key))).status, 409);
  assert.equal(await write(originalId, 20, 100), false);
  assert.equal(await store.getPassCredits(originalId), 19);
  assert.equal(validations, 1);
});

test("an ambiguous Polar timeout triggers a read-only usage check on retry", async () => {
  process.env.POLAR_ORGANIZATION_ID = "test";
  const key = { licenseKey: randomBytes(16).toString("hex") };
  const increments = [];
  global.fetch = async (_, options) => {
    increments.push(JSON.parse(options.body).increment_usage);
    if (increments.length === 1) throw new DOMException("timeout", "TimeoutError");
    return Response.json({ status: "granted", limit_usage: 20, usage: 1 });
  };
  assert.equal((await redeem.POST(req(key))).status, 503);
  assert.equal((await redeem.POST(req(key))).status, 200);
  assert.deepEqual(increments, [1, undefined]);
});

const videoAfter = require("@/app/api/video-after/route");
const validPngBase64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]).toString("base64");
const geminiImageOk = (note = "Redesigned angle.") =>
  Response.json({
    candidates: [{
      content: {
        parts: [
          { inlineData: { mimeType: "image/png", data: validPngBase64 } },
          { text: note },
        ],
      },
    }],
  });

async function issuePaidCookie(credits = 5) {
  const jti = randomBytes(16).toString("hex");
  await store.setPassCredits(jti, credits, 3600);
  const token = guard.signPass({ jti, plan: "creator", issuedAt: Date.now() });
  return { jti, cookie: `${guard.PASS_COOKIE_NAME}=${token}` };
}

test("video-after validates inputs before metering and requires 2 paid credits", async () => {
  let calls = 0;
  global.fetch = async () => { calls++; return geminiImageOk(); };

  // Bad inputs rejected with 400 before checking quota
  assert.equal((await videoAfter.POST(req({ action: "unknown" }))).status, 400);
  assert.equal((await videoAfter.POST(req({
    action: "start", frame: { timestampSec: 0, ...jpeg }, roomType: "studio", styleId: "custom", customPrompt: "",
  }))).status, 400);
  assert.equal((await videoAfter.POST(req({
    action: "start", frame: { timestampSec: 0, ...jpeg }, roomType: "studio", styleId: "japandi", totalAngles: 5,
  }))).status, 400);

  // Free user rejected with 402
  const startBody = {
    action: "start", frame: { timestampSec: 0.2, ...jpeg }, roomType: "studio", styleId: "japandi", totalAngles: 3,
  };
  assert.equal((await videoAfter.POST(req(startBody))).status, 402);

  // 1-credit pass rejected with 402 and keeps its 1 credit intact
  const { jti, cookie } = await issuePaidCookie(1);
  assert.equal((await videoAfter.POST(req(startBody, "192.0.2.1", cookie))).status, 402);
  assert.equal(await store.getPassCredits(jti), 1);
  assert.equal(calls, 0);
});

test("video-after runs 3-angle style-matched tour and blocks angle replay and cross-pass tokens", async () => {
  const { jti, cookie } = await issuePaidCookie(4);
  const { cookie: otherCookie } = await issuePaidCookie(4);
  const imageRequests = [];

  global.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    if (body.generationConfig?.responseModalities) {
      imageRequests.push(body);
      return geminiImageOk(`Angle note #${imageRequests.length}`);
    }
    return geminiResult({
      estimatedBudget: "$400 – $800 DIY",
      budgetTip: "Start with warm lighting and curtains.",
      shoppingItems: [{
        name: "Oak floor lamp", category: "Lighting", impact: "Must-Have",
        priceRange: "$80 – $120", searchQuery: "oak tripod floor lamp",
      }],
    });
  };

  const startRes = await videoAfter.POST(req({
    action: "start",
    frame: { timestampSec: 0.1, ...jpeg },
    roomType: "studio",
    styleId: "custom",
    customPrompt: "따뜻한 우드톤과 간접조명이 있는 아늑한 방",
    totalAngles: 3,
  }, "192.0.2.1", cookie));
  assert.equal(startRes.status, 200);
  const started = await startRes.json();
  assert.equal(started.remainingCredits, 2);
  assert.equal(await store.getPassCredits(jti), 2);
  assert.equal(started.angle.index, 0);
  assert.equal(started.analyzedFromImage, true);
  assert.ok(started.tourToken);

  // Cross-pass caller is blocked with 403
  const crossRes = await videoAfter.POST(req({
    action: "angle",
    tourToken: started.tourToken,
    angleIndex: 1,
    frame: { timestampSec: 4.5, ...jpeg },
    referenceImageBase64: jpeg.imageBase64,
    referenceMimeType: jpeg.mimeType,
  }, "192.0.2.2", otherCookie));
  assert.equal(crossRes.status, 403);

  // Tampered token is rejected with 401
  const tamperedRes = await videoAfter.POST(req({
    action: "angle",
    tourToken: started.tourToken + "x",
    angleIndex: 1,
    frame: { timestampSec: 4.5, ...jpeg },
    referenceImageBase64: jpeg.imageBase64,
    referenceMimeType: jpeg.mimeType,
  }, "192.0.2.1", cookie));
  assert.equal(tamperedRes.status, 401);

  // Parallel follow-up angles 1 and 2 succeed and receive the reference image
  const [a1, a2] = await Promise.all([1, 2].map(angleIndex =>
    videoAfter.POST(req({
      action: "angle",
      tourToken: started.tourToken,
      angleIndex,
      frame: { timestampSec: angleIndex * 4, ...jpeg },
      referenceImageBase64: jpeg.imageBase64,
      referenceMimeType: jpeg.mimeType,
    }, "192.0.2.1", cookie))
  ));
  assert.equal(a1.status, 200);
  assert.equal(a2.status, 200);
  assert.equal(await store.getPassCredits(jti), 2);
  assert.equal(imageRequests.length, 3);
  // Follow-up requests must include BOTH the before frame AND the anchor reference image
  assert.equal(imageRequests[1].contents[0].parts.filter(p => p.inlineData).length, 2);
  assert.equal(imageRequests[2].contents[0].parts.filter(p => p.inlineData).length, 2);

  // Replaying angle 1 is blocked with 409 without calling Gemini again
  const replay = await videoAfter.POST(req({
    action: "angle",
    tourToken: started.tourToken,
    angleIndex: 1,
    frame: { timestampSec: 4, ...jpeg },
    referenceImageBase64: jpeg.imageBase64,
    referenceMimeType: jpeg.mimeType,
  }, "192.0.2.1", cookie));
  assert.equal(replay.status, 409);
  assert.equal(imageRequests.length, 3);
});

test("video-after refunds all 2 credits on start failure and at most 1 credit on follow-up failures", async () => {
  const { jti, cookie } = await issuePaidCookie(4);
  global.fetch = async () => Response.json({ candidates: [] });

  const failedStart = await videoAfter.POST(req({
    action: "start",
    frame: { timestampSec: 0.1, ...jpeg },
    roomType: "bedroom",
    styleId: "japandi",
    totalAngles: 3,
  }, "192.0.2.1", cookie));
  assert.equal(failedStart.status, 502);
  assert.equal(await store.getPassCredits(jti), 4);

  // Now let start succeed, then fail BOTH angle 1 and angle 2
  let imageCalls = 0;
  global.fetch = async (_, options) => {
    const body = JSON.parse(options.body);
    if (body.generationConfig?.responseModalities) {
      imageCalls++;
      return imageCalls === 1 ? geminiImageOk() : Response.json({ candidates: [] });
    }
    return geminiResult({ shoppingItems: [] });
  };

  const okStart = await videoAfter.POST(req({
    action: "start",
    frame: { timestampSec: 0.1, ...jpeg },
    roomType: "bedroom",
    styleId: "japandi",
    totalAngles: 3,
  }, "192.0.2.1", cookie));
  assert.equal(okStart.status, 200);
  const { tourToken } = await okStart.json();
  assert.equal(await store.getPassCredits(jti), 2);

  const [fail1, fail2] = await Promise.all([1, 2].map(angleIndex =>
    videoAfter.POST(req({
      action: "angle",
      tourToken,
      angleIndex,
      frame: { timestampSec: angleIndex * 3, ...jpeg },
      referenceImageBase64: jpeg.imageBase64,
      referenceMimeType: jpeg.mimeType,
    }, "192.0.2.1", cookie))
  ));
  assert.equal(fail1.status, 502);
  assert.equal(fail2.status, 502);
  // Exactly 1 credit refunded across both failures (user pays 1 credit for the 1 completed hero angle)
  assert.equal(await store.getPassCredits(jti), 3);
});
