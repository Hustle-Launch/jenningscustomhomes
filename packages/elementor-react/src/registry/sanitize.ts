import { Parser } from "htmlparser2";
import {
  decodeCssForInspection,
  encodeCssUrlValue,
  hasBlockedCssPattern,
  stripAndValidateCssSyntax,
} from "../schemas/css-security";
import { normalizeAndValidateUrl } from "../schemas/primitives";

const ALLOWED_TAGS = new Set([
  "p",
  "br",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "a",
  "ul",
  "ol",
  "li",
  "span",
  "div",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
  "figure",
  "figcaption",
  "img",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "hr",
  "sup",
  "sub",
  "small",
]);

const VOID_TAGS = new Set(["br", "hr", "img"]);

/**
 * Tags whose entire subtree (including raw text) must be discarded rather than unwrapped.
 */
const DROP_SUBTREE_TAGS = new Set([
  "script",
  "style",
  "noscript",
  "template",
  "iframe",
  "object",
  "embed",
  "svg",
  "math",
  "head",
  "title",
  "meta",
  "link",
  "form",
  "input",
  "textarea",
  "select",
  "button",
]);

const GLOBAL_ALLOWED_ATTRS = new Set(["class", "id", "title", "role", "aria-label", "aria-hidden"]);

const TAG_ALLOWED_ATTRS: Record<string, Set<string>> = {
  a: new Set(["href", "target", "rel"]),
  img: new Set(["src", "alt", "width", "height", "loading", "decoding"]),
};

export function escapeHtmlText(input: string): string {
  return input.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function escapeHtmlAttr(input: string): string {
  return escapeHtmlText(input).replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/**
 * Pure-JS `htmlparser2` allowlist HTML sanitizer.
 * Zero `postcss`, zero JSDOM, zero Node built-ins — safe in both browsers and Cloudflare Workers SSR.
 */
export function sanitizeElementorHtml(
  dirtyHtml: string,
  options?: {
    resolveHref?: (url: string) => string;
    resolveImageSrc?: (url: string) => string;
  },
): string {
  if (!dirtyHtml) return "";

  const out: string[] = [];
  const openAllowedStack: string[] = [];
  let dropDepth = 0;

  const parser = new Parser(
    {
      onopentag(rawName, attribs) {
        const name = rawName.toLowerCase();
        if (dropDepth > 0) {
          if (!VOID_TAGS.has(name)) dropDepth++;
          return;
        }
        if (DROP_SUBTREE_TAGS.has(name)) {
          if (!VOID_TAGS.has(name)) dropDepth = 1;
          return;
        }
        if (!ALLOWED_TAGS.has(name)) {
          return;
        }

        const tagAttrs = TAG_ALLOWED_ATTRS[name];
        const safeAttrs: string[] = [];
        let hasTargetBlank = false;
        const relTokens = new Set<string>();

        for (const [rawKey, rawVal] of Object.entries(attribs)) {
          const key = rawKey.toLowerCase();
          if (key.startsWith("on") || key === "style") continue;
          if (!GLOBAL_ALLOWED_ATTRS.has(key) && !tagAttrs?.has(key)) continue;

          if (name === "a" && key === "href") {
            let safeHref = normalizeAndValidateUrl(rawVal, { allowMailTelHash: true });
            if (safeHref && options?.resolveHref) {
              safeHref = normalizeAndValidateUrl(options.resolveHref(safeHref), {
                allowMailTelHash: true,
              });
            }
            if (!safeHref) continue;
            safeAttrs.push(`href="${escapeHtmlAttr(safeHref)}"`);
            continue;
          }

          if (name === "img" && key === "src") {
            let safeSrc = normalizeAndValidateUrl(rawVal, { allowMailTelHash: false });
            if (safeSrc && options?.resolveImageSrc) {
              safeSrc = normalizeAndValidateUrl(options.resolveImageSrc(safeSrc), {
                allowMailTelHash: false,
              });
            }
            if (!safeSrc) continue;
            safeAttrs.push(`src="${escapeHtmlAttr(safeSrc)}"`);
            continue;
          }

          if (name === "a" && key === "target") {
            const val = rawVal.trim().toLowerCase();
            if (val === "_blank" || val === "_self") {
              safeAttrs.push(`target="${val}"`);
              if (val === "_blank") hasTargetBlank = true;
            }
            continue;
          }

          if (name === "a" && key === "rel") {
            for (const token of rawVal.split(/\s+/)) {
              const t = token.toLowerCase();
              if (
                t === "nofollow" ||
                t === "noopener" ||
                t === "noreferrer" ||
                t === "ugc" ||
                t === "sponsored"
              ) {
                relTokens.add(t);
              }
            }
            continue;
          }

          if ((key === "width" || key === "height") && !/^\d{1,5}$/.test(rawVal.trim())) {
            continue;
          }

          safeAttrs.push(`${key}="${escapeHtmlAttr(rawVal)}"`);
        }

        if (name === "a") {
          if (hasTargetBlank) {
            relTokens.add("noopener");
            relTokens.add("noreferrer");
          }
          if (relTokens.size > 0) {
            safeAttrs.push(`rel="${[...relTokens].join(" ")}"`);
          }
        }

        const attrStr = safeAttrs.length > 0 ? ` ${safeAttrs.join(" ")}` : "";
        out.push(`<${name}${attrStr}>`);
        if (!VOID_TAGS.has(name)) {
          openAllowedStack.push(name);
        }
      },
      ontext(text) {
        if (dropDepth > 0) return;
        out.push(escapeHtmlText(text));
      },
      onclosetag(rawName) {
        const name = rawName.toLowerCase();
        if (dropDepth > 0) {
          if (!VOID_TAGS.has(name)) dropDepth--;
          return;
        }
        if (!ALLOWED_TAGS.has(name) || VOID_TAGS.has(name)) return;
        const idx = openAllowedStack.lastIndexOf(name);
        if (idx >= 0) {
          while (openAllowedStack.length > idx) {
            const closing = openAllowedStack.pop();
            if (closing) out.push(`</${closing}>`);
          }
        }
      },
    },
    { decodeEntities: true, recognizeSelfClosing: true },
  );

  parser.write(dirtyHtml);
  parser.end();

  while (openAllowedStack.length > 0) {
    const closing = openAllowedStack.pop();
    if (closing) out.push(`</${closing}>`);
  }

  return out.join("");
}

/**
 * Fail-closed CSS sanitizer for Elementor scoped rules & `custom_css`.
 * - Single-pass tokenizer strips comments and rejects unclosed comments, unescaped newlines in strings
 *   (`<bad-string-token>`), backslash escapes outside strings, unbalanced `{}`/`()`, and nested `{}` when `declarationsOnly: true`
 * - Decodes CSS hex escapes before blocking `@import`, `@charset`, `expression(`, `image-set(`, `src(`, `image(`, etc.
 * - Rewrites Elementor Pro `selector` keyword ONLY outside strings/URLs and never after `.`, `#`, or identifier chars
 * - Parses and validates every `url(...)` token strictly, percent-encoding special chars and rejecting obfuscated/escaped `url(`
 * - Escapes `<` as `\3c ` AFTER all rewrites so `<style>` can never be closed prematurely
 */
export function sanitizeElementorCss(
  rawCss: string,
  options?: {
    elementId?: string;
    resolveMediaUrl?: (url: string) => string;
    declarationsOnly?: boolean;
  },
): string {
  if (!rawCss) return "";

  const syntax = stripAndValidateCssSyntax(rawCss, {
    declarationsOnly: options?.declarationsOnly,
    rejectUnquotedAt: options?.declarationsOnly,
  });
  if (!syntax.valid) {
    return "";
  }

  if (hasBlockedCssPattern(syntax.stripped)) {
    return "";
  }

  const inspected = decodeCssForInspection(syntax.stripped);
  const decodedUrlCount = (inspected.match(/\burl\s*\(/gi) ?? []).length;

  const validElementId =
    options?.elementId && /^[a-zA-Z0-9_-]{1,64}$/.test(options.elementId)
      ? options.elementId
      : undefined;

  const src = syntax.stripped;
  let out = "";
  let inSingle = false;
  let inDouble = false;
  let matchedUrlCount = 0;

  for (let i = 0; i < src.length; ) {
    const ch = src[i] ?? "";

    if (inSingle || inDouble) {
      if (ch === "\\" && i + 1 < src.length) {
        out += ch + (src[i + 1] ?? "");
        i += 2;
        continue;
      }
      if (ch === "'" && inSingle) inSingle = false;
      else if (ch === '"' && inDouble) inDouble = false;
      out += ch;
      i++;
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      out += ch;
      i++;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      out += ch;
      i++;
      continue;
    }

    // Detect `url(` outside strings (case-insensitive, not preceded by identifier/hyphen)
    const prev = i > 0 ? (src[i - 1] ?? "") : "";
    if (
      (ch === "u" || ch === "U") &&
      !/[\w-]/.test(prev) &&
      /^url\s*\(/i.test(src.slice(i, i + 16))
    ) {
      const openIdx = src.indexOf("(", i);
      if (openIdx < 0) return "";
      let j = openIdx + 1;
      while (j < src.length && /\s/.test(src[j] ?? "")) j++;

      let rawUrl = "";
      const quote = src[j];
      if (quote === '"' || quote === "'") {
        j++;
        const start = j;
        while (j < src.length && src[j] !== quote) {
          if (src[j] === "\\" || src[j] === "\n") return "";
          j++;
        }
        if (j >= src.length) return "";
        rawUrl = src.slice(start, j).trim();
        j++; // consume closing quote
        while (j < src.length && /\s/.test(src[j] ?? "")) j++;
        if (src[j] !== ")") return "";
        j++; // consume ')'
      } else {
        const start = j;
        while (j < src.length && src[j] !== ")") {
          if (/["'\\(\s{};[\]]/.test(src[j] ?? "")) return "";
          j++;
        }
        if (j >= src.length) return "";
        rawUrl = src.slice(start, j).trim();
        if (rawUrl.includes("/*") || rawUrl.includes("*/")) return "";
        j++; // consume ')'
      }

      matchedUrlCount++;
      const rewritten = options?.resolveMediaUrl ? options.resolveMediaUrl(rawUrl) : rawUrl;
      const safe = normalizeAndValidateUrl(rewritten, { allowMailTelHash: false });
      if (!safe) {
        return "";
      }
      out += `url("${encodeCssUrlValue(safe)}")`;
      i = j;
      continue;
    }

    // Rewrite Elementor `selector` keyword outside strings/URLs and never after `.`, `#`, or identifier chars
    if (
      validElementId &&
      ch === "s" &&
      !/[\w.#-]/.test(prev) &&
      src.startsWith("selector", i) &&
      !/[\w-]/.test(src[i + 8] ?? "")
    ) {
      out += `[data-el-id="${validElementId}"]`;
      i += 8;
      continue;
    }

    out += ch;
    i++;
  }

  // Fail closed if any CSS-escaped `url(` bypassed tokenization or post-rewrite syntax is invalid
  if (matchedUrlCount < decodedUrlCount) {
    return "";
  }
  const postSyntax = stripAndValidateCssSyntax(out, {
    declarationsOnly: options?.declarationsOnly,
    rejectUnquotedAt: options?.declarationsOnly,
  });
  if (!postSyntax.valid) {
    return "";
  }

  // Escape any `<` AFTER all rewrites so `<style>` can never be closed prematurely
  return out.replace(/</g, "\\3c ");
}
