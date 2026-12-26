/**
 * Shared fail-closed CSS security validators used by schemas, token emitters,
 * style-mapper, and the runtime CSS sanitizer. Zero external dependencies.
 */

const BLOCKED_CSS_PATTERNS: readonly RegExp[] = [
  /@import\b/i,
  /@charset\b/i,
  /expression\s*\(/i,
  /-moz-binding\s*:/i,
  /behavior\s*:/i,
  /javascript\s*:/i,
  /vbscript\s*:/i,
  /data\s*:\s*text\/html/i,
  /data\s*:\s*image\/svg\+xml/i,
  /\b(?:image-set|src|image)\s*\(/i,
];

/**
 * Strip real CSS comments outside quoted strings (returns null if unclosed `/*` or stray `*\/`).
 */
function stripCssCommentsStringAware(css: string): string | null {
  const normalized = css.replace(/\r\n|\r|\f/g, "\n");
  let out = "";
  let inSingle = false;
  let inDouble = false;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i] ?? "";
    const next = normalized[i + 1] ?? "";

    if (inSingle || inDouble) {
      if (ch === "\\" && i + 1 < normalized.length) {
        out += ch + next;
        i++;
        continue;
      }
      if (ch === "'" && inSingle) inSingle = false;
      else if (ch === '"' && inDouble) inDouble = false;
      out += ch;
      continue;
    }

    if (ch === "/" && next === "*") {
      const endIdx = normalized.indexOf("*/", i + 2);
      if (endIdx < 0) return null;
      i = endIdx + 1;
      continue;
    }
    if (ch === "*" && next === "/") {
      return null;
    }
    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    out += ch;
  }

  return out;
}

/**
 * Decode CSS hex escapes (`\69 ` -> `i`) after string-aware comment stripping so
 * CSS comment delimiters inside string literals can NEVER erase blocked constructs between them.
 */
export function decodeCssForInspection(css: string): string {
  const commentFree = stripCssCommentsStringAware(css);
  if (commentFree === null) return "";
  return commentFree
    .replace(/\\\n/g, "")
    .replace(/\\([0-9a-fA-F]{1,6})(?:\r\n|[ \t\n\r\f])?/g, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/\\(.)/g, "$1");
}

export function hasBlockedCssPattern(css: string): boolean {
  const commentFree = stripCssCommentsStringAware(css);
  if (commentFree === null) return true;
  const inspected = decodeCssForInspection(css);
  for (const pat of BLOCKED_CSS_PATTERNS) {
    if (pat.test(inspected) || pat.test(commentFree)) return true;
  }
  return false;
}

/**
 * Single-pass CSS syntax validator that strips closed comments and fails closed on:
 * - unclosed `/*` or stray `*\/` comments
 * - unescaped newlines inside single/double quoted strings (`<bad-string-token>` breakouts)
 * - backslash escapes outside quoted strings (identifier escape brace/quote desync)
 * - unbalanced or cross-nested `{}` / `()` / `[]` (strict LIFO delimiter stack) or unclosed strings
 * - nested `{` / `}` or unquoted `@` when `declarationsOnly: true`
 */
export function stripAndValidateCssSyntax(
  rawCss: string,
  options?: { declarationsOnly?: boolean; rejectUnquotedAt?: boolean },
): { valid: true; stripped: string } | { valid: false; stripped: "" } {
  const normalized = rawCss.replace(/\r\n|\r|\f/g, "\n");
  const declarationsOnly = options?.declarationsOnly ?? false;
  const rejectUnquotedAt = options?.rejectUnquotedAt ?? false;
  let out = "";
  let inSingle = false;
  let inDouble = false;
  const stack: Array<"{" | "(" | "["> = [];

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i] ?? "";
    const next = normalized[i + 1] ?? "";

    if (inSingle || inDouble) {
      if (ch === "\n") {
        // CSS Syntax Level 3 terminates strings at unescaped newlines (<bad-string-token>)
        return { valid: false, stripped: "" };
      }
      if (ch === "\\") {
        if (i + 1 >= normalized.length) {
          return { valid: false, stripped: "" };
        }
        out += ch + next;
        i++;
        continue;
      }
      if (ch === "'" && inSingle) {
        inSingle = false;
      } else if (ch === '"' && inDouble) {
        inDouble = false;
      }
      out += ch;
      continue;
    }

    // Outside quoted strings
    if (ch === "/" && next === "*") {
      const endIdx = normalized.indexOf("*/", i + 2);
      if (endIdx < 0) {
        return { valid: false, stripped: "" };
      }
      i = endIdx + 1;
      continue;
    }
    if (ch === "*" && next === "/") {
      return { valid: false, stripped: "" };
    }
    if (ch === "\\") {
      // Reject backslash escapes outside strings to prevent identifier-escape parser desync
      return { valid: false, stripped: "" };
    }
    if (rejectUnquotedAt && ch === "@") {
      return { valid: false, stripped: "" };
    }
    if (ch === "'") {
      inSingle = true;
      out += ch;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      out += ch;
      continue;
    }
    if (ch === "{") {
      if (declarationsOnly) return { valid: false, stripped: "" };
      stack.push("{");
      out += ch;
      continue;
    }
    if (ch === "}") {
      if (declarationsOnly || stack.pop() !== "{") return { valid: false, stripped: "" };
      out += ch;
      continue;
    }
    if (ch === "(") {
      stack.push("(");
      out += ch;
      continue;
    }
    if (ch === ")") {
      if (stack.pop() !== "(") return { valid: false, stripped: "" };
      out += ch;
      continue;
    }
    if (ch === "[") {
      stack.push("[");
      out += ch;
      continue;
    }
    if (ch === "]") {
      if (stack.pop() !== "[") return { valid: false, stripped: "" };
      out += ch;
      continue;
    }
    out += ch;
  }

  if (inSingle || inDouble || stack.length !== 0) {
    return { valid: false, stripped: "" };
  }

  return { valid: true, stripped: out };
}

/**
 * Validate a CSS selector or `@media` header string (no comments, escapes, at-rules, braces,
 * semicolons, `<`, control/newline chars even at edges, or unbalanced quotes/parens/brackets).
 */
export function isSafeCssRuleHeader(
  value: string,
  kind: "selector" | "media" = "selector",
): boolean {
  // Check raw untrimmed value for newlines and control chars first
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return false;
  }
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/[<{};\\@\r\n\f]/.test(trimmed)) return false;
  if (trimmed.includes("/*") || trimmed.includes("*/")) return false;
  if (kind === "media" && /["']/.test(trimmed)) return false;
  const syntax = stripAndValidateCssSyntax(trimmed, { declarationsOnly: true });
  return syntax.valid;
}

/**
 * Validate a CSS custom property value or `var(..., fallback)` token value.
 * Blocks comments, escapes, quotes, parens (when `allowParens` is false), `url(`, and breakouts.
 */
export function isSafeCssTokenValue(
  value: string,
  options?: { allowParens?: boolean; allowQuotes?: boolean },
): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return false;
  }
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/[<{};\\@\r\n\f]/.test(trimmed)) return false;
  if (trimmed.includes("/*") || trimmed.includes("*/")) return false;
  if (!options?.allowParens && /[()]/.test(trimmed)) return false;
  if (!options?.allowQuotes && /["']/.test(trimmed)) return false;
  if (/\b(?:url|image-set|src|image|expression)\s*\(/i.test(trimmed)) return false;
  const syntax = stripAndValidateCssSyntax(trimmed, { declarationsOnly: true });
  return syntax.valid;
}

/**
 * Validate a single Mode A CSS declaration value (e.g. `background_color`, `flex_direction`, `padding`).
 */
export function isSafeCssDeclarationValue(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return false;
  }
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/[<{};\\@\r\n\f]/.test(trimmed)) return false;
  if (trimmed.includes("/*") || trimmed.includes("*/")) return false;
  if (hasBlockedCssPattern(trimmed)) return false;
  const syntax = stripAndValidateCssSyntax(trimmed, {
    declarationsOnly: true,
    rejectUnquotedAt: true,
  });
  return syntax.valid;
}

/**
 * Percent-encode special characters in a validated URL before interpolating into CSS `url("...")`.
 */
export function encodeCssUrlValue(url: string): string {
  return url
    .replace(/\\/g, "%5C")
    .replace(/"/g, "%22")
    .replace(/'/g, "%27")
    .replace(/\(/g, "%28")
    .replace(/\)/g, "%29")
    .replace(/\{/g, "%7B")
    .replace(/\}/g, "%7D")
    .replace(/</g, "%3C")
    .replace(/>/g, "%3E")
    .replace(/\s/g, "%20");
}
