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

- The live WordPress origin (`75.98.174.238`, A2 Hosting) and Bluehost mail/cPanel host (`50.87.199.144`, `box2356.bluehost.com`) remain untouched as rollback.
- Non-production builds and `*.workers.dev` preview hosts fail closed: `X-Robots-Tag: noindex, nofollow`, `robots.txt Disallow: /`, and `FORM_DELIVERY_MODE=test` routing exclusively to `TEST_RECIPIENT_EMAIL` (never `sam@jenningscustomhomes.com`).
- **Cloudflare Zone (staged, NS not switched)**: Zone ID `d2ef5c6b82619d8923397e8c4f64487f` (`SSL/TLS: strict`), assigned Cloudflare nameservers `becky.ns.cloudflare.com` and `yevgen.ns.cloudflare.com`. All 21 live Bluehost DNS records (2 web `A`, 11 mail/cPanel/wildcard `A`, `MX`, `_autodiscover._tcp` `SRV`, and 6 `TXT` including SPF, `default._domainkey` DKIM, `_dmarc`, Google & GlobalSign verifications) are copied verbatim (`proxied: false`). Authoritative DNS currently remains at Bluehost (`ns1.bluehost.com` / `ns2.bluehost.com`) pending cutover approval.
