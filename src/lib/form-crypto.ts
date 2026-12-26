const MIN_DWELL_MS = 2500;
const MAX_TOKEN_AGE_MS = 2 * 60 * 60 * 1000; // 2 hours

export function escapeEmailHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isDisallowedHeaderControlCode(code: number): boolean {
  return (
    code <= 0x1f ||
    code === 0x7f ||
    (code >= 0x80 && code <= 0x9f) ||
    code === 0x2028 ||
    code === 0x2029 ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  );
}

export function sanitizeHeaderLine(input: string, maxLen = 160): string {
  let out = "";
  let prevSpace = false;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (isDisallowedHeaderControlCode(code)) {
      if (!prevSpace) {
        out += " ";
        prevSpace = true;
      }
    } else {
      out += input[i];
      prevSpace = false;
    }
  }
  return out.trim().slice(0, maxLen);
}

/**
 * Canonicalize client IPs before rate-limit hashing:
 * - Expands IPv6 (including trailing dotted-quad IPv4) into 8 16-bit hex groups first
 * - Unwraps ALL IPv4-mapped IPv6 representations (`::ffff:1.2.3.4`, `::ffff:cb00:7105`, expanded forms) to IPv4
 * - Collapses remaining IPv6 addresses to their `/64` prefix so interface-ID rotation cannot bypass rate limits
 */
export function canonicalizeClientIp(rawIp: string | null | undefined): string {
  const trimmed =
    (rawIp ?? "")
      .trim()
      .toLowerCase()
      .replace(/^\[|\]$/g, "")
      .split("%")[0] ?? "";
  if (!trimmed) return "127.0.0.1";

  if (!trimmed.includes(":")) return trimmed;

  // Convert optional trailing dotted-quad IPv4 (`...192.0.2.1`) into two 16-bit hex groups
  let v6 = trimmed;
  const dottedMatch = v6.match(/:(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (dottedMatch) {
    const octets = dottedMatch.slice(1, 5).map((o) => Number.parseInt(o, 10));
    if (octets.every((n) => Number.isFinite(n) && n >= 0 && n <= 255)) {
      const hi = (((octets[0] ?? 0) << 8) | (octets[1] ?? 0)).toString(16);
      const lo = (((octets[2] ?? 0) << 8) | (octets[3] ?? 0)).toString(16);
      v6 = `${v6.slice(0, dottedMatch.index)}:${hi}:${lo}`;
    }
  }

  // Expand `::` into 8 zero-padded 16-bit groups
  const [leftRaw, rightRaw] = v6.split("::");
  const left = leftRaw ? leftRaw.split(":").filter(Boolean) : [];
  const right = rightRaw ? rightRaw.split(":").filter(Boolean) : [];
  const missing = Math.max(0, 8 - (left.length + right.length));
  const groups = [...left, ...Array.from({ length: missing }, () => "0"), ...right]
    .slice(0, 8)
    .map((g) => g.padStart(4, "0"));

  // Unwrap IPv4-mapped IPv6 (`0000:0000:0000:0000:0000:ffff:<hi>:<lo>`) back to dotted-quad IPv4
  if (
    groups.length === 8 &&
    groups[0] === "0000" &&
    groups[1] === "0000" &&
    groups[2] === "0000" &&
    groups[3] === "0000" &&
    groups[4] === "0000" &&
    groups[5] === "ffff"
  ) {
    const hi = Number.parseInt(groups[6] ?? "0", 16);
    const lo = Number.parseInt(groups[7] ?? "0", 16);
    if (Number.isFinite(hi) && Number.isFinite(lo)) {
      return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
    }
  }

  return `${groups.slice(0, 4).join(":")}::/64`;
}

export async function hmacSha256Hex(secret: string, payload: string): Promise<string> {
  if (!secret) throw new Error("HMAC secret must be non-empty");
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(payload));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function constantTimeHexEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function signFormToken(
  secret: string,
  formId: string,
  issuedAt = Date.now(),
  ipBinding = "",
): Promise<string> {
  if (!secret) throw new Error("FORM_HMAC_SECRET must be configured");
  const ts = Math.trunc(issuedAt);
  const nonceBytes = new Uint8Array(8);
  crypto.getRandomValues(nonceBytes);
  const nonce = [...nonceBytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  const wirePayload = `${formId}.${ts}.${nonce}`;
  // Explicit domain separation + IP binding (omitted from wire token)
  const sig = await hmacSha256Hex(secret, `form-token:${wirePayload}:${ipBinding}`);
  return `${wirePayload}.${sig}`;
}

export async function verifyFormToken(
  secret: string,
  token: string | undefined,
  expectedFormId: string,
  now = Date.now(),
  ipBinding = "",
): Promise<{ ok: boolean; reason?: string }> {
  if (!secret) return { ok: false, reason: "Form verification unavailable" };
  if (!token) return { ok: false, reason: "Missing form session token" };
  const parts = token.split(".");
  if (parts.length !== 4) return { ok: false, reason: "Malformed form session token" };
  const [formId, issuedStr, nonce, sig] = parts;
  if (!formId || !issuedStr || !nonce || !sig) return { ok: false, reason: "Malformed token" };
  if (formId !== expectedFormId) return { ok: false, reason: "Token form mismatch" };
  if (!/^\d+$/.test(issuedStr)) return { ok: false, reason: "Invalid form timestamp" };

  const issuedAt = Number(issuedStr);
  if (!Number.isSafeInteger(issuedAt) || issuedAt <= 0 || issuedAt > now) {
    return { ok: false, reason: "Invalid form timestamp" };
  }

  const expectedSig = await hmacSha256Hex(
    secret,
    `form-token:${formId}.${issuedStr}.${nonce}:${ipBinding}`,
  );
  if (!constantTimeHexEqual(sig, expectedSig)) {
    return { ok: false, reason: "Invalid form signature" };
  }

  const elapsed = now - issuedAt;
  if (elapsed < MIN_DWELL_MS) {
    return { ok: false, reason: "Submitted too quickly. Please take a moment and try again." };
  }
  if (elapsed > MAX_TOKEN_AGE_MS) {
    return { ok: false, reason: "Form session expired. Please refresh the page and submit again." };
  }

  return { ok: true };
}
