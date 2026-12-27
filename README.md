# Jennings Custom Homes (`www.jenningscustomhomes.com`)

TanStack Start + TanStack Router + TanStack Query + Tailwind v4 + shadcn/ui + Convex + Varlock + Resend + PostHog + Sentry migration of Jennings Custom Homes (Highlands/Cashiers, WNC), deployed on Cloudflare Workers via `vite-plus` (`vp`) and `varlock-wrangler`.

Renders directly from Zod-validated canonical Elementor JSON (`src/content/elementor/*.json`) through the reusable workspace package `@hustle-launch/elementor-react` (`packages/elementor-react/`). Zero `.mjs` page codegen.

## Stack & Commands

- `bun install` — install workspace dependencies
- `bun run extract:live` — re-extract Elementor JSON + coverage report (`docs/WIDGET-COVERAGE-REPORT.md`) from cached/live HTML + `post-*.css`
- `bun run dev` — local Vite+ dev server (`vp -C . dev`)
- `bun run build` — production Vite+ + Cloudflare Worker bundle (`vp -C . build`)
- `bun run deploy` — deploy to Cloudflare Workers via `varlock-wrangler deploy`
- `bun run lint` / `bun run lint:check` — Biome + oxlint + `tsgo` across app, `packages/elementor-react`, and `convex`
- `bun test` — run package pipeline, Jennings coverage/zero-hotlink, and form security tests

## Documentation

- [Live WordPress Audit (2026-09-09)](docs/LIVE-SITE-AUDIT.md)
- [Widget Coverage Report](docs/WIDGET-COVERAGE-REPORT.md)
- [Elementor-to-React Migration Playbook](packages/elementor-react/MIGRATION-PLAYBOOK.md)

## Client Safety, DNS & Rollback

- **Production Cutover (LIVE)**: Serving `https://www.jenningscustomhomes.com/` (and apex 301 canonical redirect from `jenningscustomhomes.com`) via Cloudflare Workers Custom Domains on Cloudflare Zone `d2ef5c6b82619d8923397e8c4f64487f` (`SSL/TLS: strict`, `always_use_https: off` so the Worker resolves `http://apex` → `https://www` in a single 301 hop, authoritative NS `becky.ns.cloudflare.com` / `yevgen.ns.cloudflare.com`).
- **Email & Legacy Hosts Preserved**: All 19 non-web DNS records remain untouched and unproxied (`proxied: false`): `MX` (`mail.jenningscustomhomes.com`), 11 Bluehost mail/cPanel/wildcard `A` records (`50.87.199.144`, `box2356.bluehost.com`), `_autodiscover._tcp` `SRV`, and 6 `TXT` records (SPF, `default._domainkey` DKIM, `_dmarc`, Google & GlobalSign verifications). The legacy WordPress origin (`75.98.174.238`, A2 Hosting) remains untouched as rollback.
- **Fail-Closed Preview Safety**: Non-production builds and `*.workers.dev` preview hosts fail closed with `X-Robots-Tag: noindex, nofollow`, `<meta name="robots" content="noindex, nofollow">`, `robots.txt Disallow: /`, and `FORM_DELIVERY_MODE=test` routing exclusively to `TEST_RECIPIENT_EMAIL` (never `sam@jenningscustomhomes.com`). Production form delivery to `sam@jenningscustomhomes.com` requires all 4 gates (`VITE_APP_ENV=production`, `FORM_DELIVERY_MODE=production`, `https:` on default port, and a production hostname).
- **Two-Tier Rollback**:
  1. _Tier 1 Fast Rollback (~5 min)_: Detach the `jenningscustomhomes.com` and `www.jenningscustomhomes.com` Worker Custom Domains, restore `A @` and `A www` → `75.98.174.238` (`proxied: false`), and redeploy the Worker with `FORM_DELIVERY_MODE=test`.
  2. _Tier 2 Full Rollback_: Restore Bluehost nameservers (`ns1.bluehost.com` / `ns2.bluehost.com`) at the registrar.
