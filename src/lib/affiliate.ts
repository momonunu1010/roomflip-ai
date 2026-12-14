const RAW_AMAZON_TAG = process.env.NEXT_PUBLIC_AMAZON_AFFILIATE_TAG?.trim() ?? "";
const AMAZON_TAG = /^[a-zA-Z0-9._-]{2,64}$/.test(RAW_AMAZON_TAG) ? RAW_AMAZON_TAG : "";
const COUPANG_ENABLED = process.env.NEXT_PUBLIC_COUPANG_SEARCH_ENABLED?.trim() === "true";

export const AMAZON_DISCLOSURE =
  "As an Amazon Associate, RoomFlip AI earns from qualifying purchases.";

export function hasAmazonAffiliate(): boolean {
  return AMAZON_TAG.length > 0;
}

export function amazonSearchUrl(query: string): string {
  const params = new URLSearchParams({ k: query });
  if (AMAZON_TAG) params.set("tag", AMAZON_TAG);
  return `https://www.amazon.com/s?${params.toString()}`;
}

export function ikeaSearchUrl(query: string): string {
  return `https://www.ikea.com/us/en/search/?q=${encodeURIComponent(query)}`;
}

export function googleShopUrl(query: string): string {
  return `https://www.google.com/search?tbm=shop&q=${encodeURIComponent(query)}`;
}

export function coupangSearchUrl(query: string): string {
  return `https://www.coupang.com/np/search?q=${encodeURIComponent(query)}`;
}

export function shouldShowCoupang(itemName: string): boolean {
  return COUPANG_ENABLED || /[가-힣]/.test(itemName);
}

export function affiliateRel(sponsored: boolean): string {
  return sponsored ? "noopener noreferrer sponsored" : "noopener noreferrer";
}
