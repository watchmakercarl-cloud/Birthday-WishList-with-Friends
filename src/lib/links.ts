/**
 * Finds the web address in whatever was pasted. Shop apps often share a whole
 * sentence ("Look at this! https://a.co/d/xyz"), and people type "etsy.com/...".
 */
export function cleanLink(input: string): string | null {
  const text = input.trim();
  const found = text.match(/https?:\/\/\S+/i)?.[0] ?? (/\s/.test(text) || /^[a-z][a-z0-9+.-]*:/i.test(text) ? '' : `https://${text}`);
  try {
    const url = new URL(found);
    if (!/^https?:$/.test(url.protocol) || !/\.[a-z0-9-]{2,}$/i.test(url.hostname)) return null;
    if (url.username || url.password) return null;
    return url.href.length <= 2000 ? url.href : null;
  } catch {
    return null;
  }
}

const SHOPS: [RegExp, string][] = [
  [/(^|\.)(amazon\.[a-z.]+|a\.co|amzn\.[a-z]+)$/, 'Amazon'],
  [/(^|\.)etsy\.com$/, 'Etsy'],
  [/(^|\.)ebay\.[a-z.]+$/, 'eBay'],
  [/(^|\.)target\.com$/, 'Target'],
  [/(^|\.)walmart\.com$/, 'Walmart'],
  [/(^|\.)(google\.[a-z.]+|goo\.gl)$/, 'Google Shopping'],
];

/** A short shop name for a link, falling back to its domain. */
export function shopName(link: string) {
  const host = new URL(link).hostname.toLowerCase();
  return SHOPS.find(([pattern]) => pattern.test(host))?.[1] ?? host.replace(/^www\./, '');
}

/** Reads what Android passes along when someone shares a product to the app. */
export function fromShare(params: URLSearchParams) {
  const parts = ['url', 'text', 'title'].map((key) => params.get(key) ?? '');
  const url = parts.map((part) => part.match(/https?:\/\/\S+/i)?.[0]).find(Boolean) ?? '';
  const title = [parts[2], parts[1]]
    .map((part) => part.replace(/https?:\/\/\S+/gi, '').trim())
    .find(Boolean) ?? '';
  return { url, title: title.slice(0, 120) };
}

export const googleShoppingSearch = (name: string) =>
  `https://www.google.com/search?udm=28&q=${encodeURIComponent(name)}`;
export const amazonSearch = (name: string) =>
  `https://www.amazon.com/s?k=${encodeURIComponent(name)}`;
