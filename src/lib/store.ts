// Never switch to local balances when a configured Redis instance is unavailable.
type Entry = { value: number | string; expiresAt: number };
type Memory = { entries: Map<string, Entry>; nextSweep: number; warned: boolean };
const runtime = globalThis as typeof globalThis & { roomFlipStore?: Memory };

function memory() {
  const state = runtime.roomFlipStore ??= { entries: new Map(), nextSweep: 0, warned: false };
  if (!state.warned && process.env.NODE_ENV === "production") {
    state.warned = true;
    console.warn("RoomFlip is using temporary per-process balances and limits. Connect Upstash Redis before accepting payments.");
  }
  const now = Date.now();
  if (now >= state.nextSweep) {
    for (const [key, entry] of state.entries) {
      if (entry.expiresAt <= now) state.entries.delete(key);
    }
    state.nextSweep = now + 60_000;
  }
  return state.entries;
}

export function memoryPreview() {
  return process.env.NODE_ENV === "production" && process.env.ALLOW_MEMORY_STORE === "true"
    && !process.env.UPSTASH_REDIS_REST_URL?.trim() && !process.env.KV_REST_API_URL?.trim();
}

async function command(
  args: (string | number)[],
  local: (entries: Map<string, Entry>) => string | number | null,
): Promise<string | number | null> {
  const upstash = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const url = upstash || process.env.KV_REST_API_URL?.trim();
  const token = upstash ? process.env.UPSTASH_REDIS_REST_TOKEN?.trim() : process.env.KV_REST_API_TOKEN?.trim();
  if (!url && !token && !process.env.UPSTASH_REDIS_REST_TOKEN?.trim()) {
    if (process.env.NODE_ENV === "production" && !memoryPreview()) throw new Error("Store unavailable");
    return local(memory());
  }
  if (!url || !token) throw new Error("Incomplete store configuration");
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("Store unavailable");
  const data = await response.json();
  if (data.error || !("result" in data)) throw new Error("Store command failed");
  return data.result;
}

function current(entries: Map<string, Entry>, key: string) {
  const entry = entries.get(key);
  if (entry && entry.expiresAt > Date.now()) return entry;
  entries.delete(key);
}

function number(value: string | number | null) {
  if (value === null || !Number.isSafeInteger(Number(value))) throw new Error("Invalid store response");
  return Number(value);
}

export async function getCounter(key: string) {
  const result = await command(["GET", key], entries => current(entries, key)?.value ?? null);
  return result === null ? 0 : number(result);
}

// Increment and set the expiration in one operation. Later hits never slide the window.
const incrementBy = `
  local exists = redis.call('EXISTS', KEYS[1])
  local delta = tonumber(ARGV[3])
  local count = redis.call('INCRBY', KEYS[1], delta)
  if exists == 0 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
  if count > tonumber(ARGV[2]) then
    redis.call('DECRBY', KEYS[1], delta)
    return -1
  end
  return count`;

export async function incrementCounterBy(key: string, ttlSec: number, delta: number, cap = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(delta) || delta <= 0) throw new Error("Invalid counter increment");
  return number(await command(["EVAL", incrementBy, 1, key, ttlSec, cap, delta], entries => {
    const entry = current(entries, key) ?? { value: 0, expiresAt: Date.now() + ttlSec * 1000 };
    if (typeof entry.value !== "number") throw new Error("Invalid counter");
    if (entry.value + delta > cap) return -1;
    entries.set(key, entry);
    return entry.value += delta;
  }));
}

export async function incrementCounter(key: string, ttlSec: number, cap = Number.MAX_SAFE_INTEGER) {
  return incrementCounterBy(key, ttlSec, 1, cap);
}

// Missing/expired and zero balances stay as they are. Never create a key on refund.
async function adjust(key: string, delta: number) {
  if (!Number.isSafeInteger(delta) || delta === 0) throw new Error("Invalid counter delta");
  const script = `
    if redis.call('EXISTS', KEYS[1]) == 0 then return -1 end
    local delta = tonumber(ARGV[1])
    local count = redis.call('INCRBY', KEYS[1], delta)
    if count < 0 then redis.call('INCRBY', KEYS[1], -delta) return -1 end
    return count`;
  return number(await command(["EVAL", script, 1, key, delta], entries => {
    const entry = current(entries, key);
    if (!entry || typeof entry.value !== "number" || entry.value + delta < 0) return -1;
    return entry.value += delta;
  }));
}

export async function decrementCounterBy(key: string, delta: number) {
  if (!Number.isSafeInteger(delta) || delta <= 0) throw new Error("Invalid counter decrement");
  return Math.max(0, await adjust(key, -delta));
}

export async function decrementCounter(key: string) {
  return decrementCounterBy(key, 1);
}

// Repeating a grant after a lost response must never refill an existing balance.
async function createOnce(key: string, value: string | number, ttlSec: number) {
  const result = await command(["SET", key, value, "NX", "EX", ttlSec], entries => {
    if (current(entries, key)) return null;
    entries.set(key, { value, expiresAt: Date.now() + ttlSec * 1000 });
    return "OK";
  });
  if (result !== "OK" && result !== null) throw new Error("Store write failed");
  return result === "OK";
}

export const setPassCredits = (jti: string, credits: number, ttlSec: number) =>
  createOnce(`credits:${jti}`, credits, ttlSec);

export const getPassCredits = (jti: string) => getCounter(`credits:${jti}`);
export const consumePassCredits = (jti: string, amount: number) => adjust(`credits:${jti}`, -amount);
export const refundPassCredits = (jti: string, amount: number) => adjust(`credits:${jti}`, amount);
export const consumePassCredit = (jti: string) => consumePassCredits(jti, 1);
export const refundPassCredit = (jti: string) => refundPassCredits(jti, 1);

export const claimTourSlot = (tourId: string, angleIndex: number, ttlSec: number) =>
  createOnce(`tour-slot:${tourId}:${angleIndex}`, "1", ttlSec);

export const claimTourPartialRefund = (tourId: string, ttlSec: number) =>
  createOnce(`tour-refund:${tourId}`, "1", ttlSec);

export const claimRedeemedKey = (hash: string, ttlSec: number, pending: string) =>
  createOnce(`redeemed:${hash}`, pending, ttlSec);

export async function getRedemption(hash: string) {
  const key = `redeemed:${hash}`;
  const result = await command(["GET", key], entries => current(entries, key)?.value ?? null);
  return typeof result === "string" ? result : null;
}

// A delayed validator must never release or replace a newer owner's claim.
export async function updateRedemption(hash: string, expected: string, next: string | null) {
  const key = `redeemed:${hash}`;
  const script = `
    if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
    if ARGV[2] == '' then return redis.call('DEL', KEYS[1]) end
    redis.call('SET', KEYS[1], ARGV[2], 'KEEPTTL')
    return 1`;
  return await command(["EVAL", script, 1, key, expected, next ?? ""], entries => {
    const entry = current(entries, key);
    if (!entry || entry.value !== expected) return 0;
    if (next === null) entries.delete(key);
    else entry.value = next;
    return 1;
  }) === 1;
}

export async function incrementVipUsage(codeHash: string, maxUses: number, ttlSec: number) {
  return await incrementCounter(`vip:${codeHash}`, ttlSec, maxUses) > 0;
}
