/** SHA-256 (hex) of UTF-8 bytes; matches Node crypto.createHash in server/gemini.mjs */
export async function sha256HexUtf8(text: string): Promise<string> {
  const buf = new TextEncoder().encode(text);
  const hashBuf = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(hashBuf)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function shortenHash(hex: string, n = 14): string {
  if (!hex) return "—";
  return hex.length <= n ? hex : `${hex.slice(0, n)}…`;
}
