# WordPress + Elementor to React Migration Playbook

This playbook documents the repeatable, end-to-end process for migrating any WordPress + Elementor website onto the standard **TanStack Start + Vite+ + Tailwind v4 + shadcn/ui + Convex + Varlock + Cloudflare Workers** stack using `@hustle-launch/elementor-react`.

> **Core Rule — Zero `.mjs` Page Codegen**: Do **not** generate `.tsx` page files from scripts. Export and validate canonical Elementor JSON (`kit.json`, `header.json`, `footer.json`, `pages/*.json`) and render them directly in React via `<ElementorDocumentRenderer />` and the typed Widget Registry.

---

## 1. Pre-Migration Site Discovery & Audit

Before writing any code, audit the live WordPress site (read-only):

1. **Enumerate every URL**:
   - Inspect `/robots.txt`, `/sitemap_index.xml`, `/page-sitemap.xml`, `/post-sitemap.xml`, `/e-landing-page-sitemap.xml`, `/category-sitemap.xml`, and `/wp-json/wp/v2/pages?per_page=100` & `/posts`.
   - Record canonical origin (`www` vs apex), trailing-slash convention (`/` vs no slash), and HTTP 301 chains.
2. **Inventory Elementor templates & plugins**:
   - Record `data-elementor-type` and `data-elementor-id` across pages (`header`, `footer`, `single-page`, `single-post`, `popup`, `wp-page`, `landing-page`) and the active Elementor Kit ID (`elementor-kit-<id>`).
   - Identify third-party Elementor plugins (e.g., Dynamic.ooo `dce-*`, ElementsKit, Gravity/WPForms).
3. **Audit media & Cloudflare Workers 25 MiB cap**:
   - List all `wp-content/uploads/` images and videos referenced on live pages.
   - Flag any video > 20 MiB or unoptimized multi-megabyte camera `.JPG`/`.GIF` files.
4. **Audit forms & lead destinations**:
   - Identify every contact, quote, newsletter, and feedback form, plus recipient emails.
   - **Client Safety Rule**: During migration and preview testing, **never** send test form emails to the client. Enforce fail-closed routing to a developer test inbox until production DNS cutover.
5. **Audit full DNS & email records (critical before cutover)**:
   - Query live authoritative nameservers for `A`, `AAAA`, `CNAME`, `MX`, `TXT` (SPF, `default._domainkey` DKIM, `_dmarc`, Google/verification), `NS`, `DS` (DNSSEC), and `SRV` (`_autodiscover._tcp`, `_caldav._tcp`, `_caldavs._tcp`, `_carddav._tcp`, `_carddavs._tcp` + companion `TXT "path=/"`) plus cPanel/mail hostnames (`mail`, `webmail`, `cpanel`, `whm`, `ftp`, `autoconfig`, `autodiscover`, `cpcalendars`, `cpcontacts`, `webdisk`).

---

## 2. Extraction Runbook & Mode Decision Tree

`@hustle-launch/elementor-react/extract` supports two extraction modes that both produce the **exact same canonical, Zod-validated `ElementorDocument` + `ElementorKit` JSON**:

| Scenario                                                    | Recommended Mode                                                                                                        | Upgrade Path                                                                             |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| SSH / WP-CLI / phpMyAdmin / Softaculous DB access available | **Mode A (`extractFromWpDbBundle`)** — canonical `_elementor_data` + `_elementor_page_settings` + Kit + Rank Math/Yoast | Native canonical source                                                                  |
| Read-only audit or host credentials unavailable             | **Mode B (`extractDocumentsFromLiveDom` + `parseKitFromCss`)** — read-only HTTP `GET` HTML + `post-*.css` AST           | Swap JSON files with Mode A export later with **zero** route or React component rewrites |

### Mode A: Exporting from WordPress Database (Read-Only)

**Option 1 — WP-CLI (preferred, automatically unserializes PHP meta):**

> First check the WordPress table prefix (`wp db prefix` or `$table_prefix` in `wp-config.php`) and substitute it if not `wp_`.
```bash
# 1. Find the active Elementor Kit ID, front page ID, and public custom post types
wp option get elementor_active_kit
wp option get page_on_front
wp post-type list --public=1 --format=json > post-types.json

# 2. Export Kit settings (map into `bundle.kitPost`)
wp post meta get "$(wp option get elementor_active_kit)" _elementor_page_settings --format=json > kit-settings.json

# 3. Export all published pages, posts, landing pages, and Elementor Theme Builder templates
# Separate `kit` -> `bundle.kitPost` and Global Widgets/Saved Sections -> `bundle.globalTemplates`
wp post list --post_type=page,post,e-landing-page,elementor_library --post_status=publish --format=json > posts.json

# 4. Export Nav Menus (for `bundle.navMenus`)
wp menu list --format=json > menus.json
# For each menu slug: wp menu item list <slug> --format=json > menu-<slug>.json

# 5. For each post ID, export Elementor, Theme Builder conditions, Featured Image & SEO meta
wp post meta list <POST_ID> --format=json > meta-<POST_ID>.json

# 6. Export Rank Math redirections (if Rank Math is installed)
wp db query "SELECT id, sources, url_to, header_code, status FROM wp_rank_math_redirections WHERE status = 'active';" --skip-column-names > rank-math-redirects.tsv
```

**Option 2 — phpMyAdmin / SQL (read-only SELECT):**

```sql
-- 1. Active Kit ID & Front Page ID
SELECT option_name, option_value
FROM wp_options
WHERE option_name IN ('elementor_active_kit', 'page_on_front');

-- 2. Published pages, posts, landing pages & Elementor Theme Builder templates
SELECT p.ID, p.post_name, p.post_title, p.post_type, p.post_status,
       p.post_excerpt, p.post_content, p.post_modified_gmt,
       pm.meta_key, pm.meta_value
FROM wp_posts p
JOIN wp_postmeta pm ON pm.post_id = p.ID
WHERE p.post_status = 'publish'
  AND p.post_type IN ('page', 'post', 'e-landing-page', 'elementor_library')
  AND pm.meta_key IN (
    '_elementor_data', '_elementor_page_settings', '_elementor_template_type',
    '_elementor_conditions', '_wp_page_template', '_thumbnail_id',
    'rank_math_title', 'rank_math_description',
    'rank_math_canonical_url', 'rank_math_robots', 'rank_math_facebook_image',
    '_yoast_wpseo_title', '_yoast_wpseo_metadesc', '_yoast_wpseo_canonical', '_yoast_wpseo_opengraph-image'
  );

-- 3. Navigation menu items (custom links + page/post targets; map into `bundle.navMenus[menuSlug]`)
SELECT t.slug AS menu_slug,
       COALESCE(NULLIF(p.post_title, ''), target.post_title) AS label,
       COALESCE(NULLIF(pm_url.meta_value, ''), CONCAT('/', target.post_name, '/')) AS url,
       pm_type.meta_value AS item_type,
       pm_obj.meta_value AS item_object,
       p.menu_order
FROM wp_terms t
JOIN wp_term_taxonomy tt ON tt.term_id = t.term_id AND tt.taxonomy = 'nav_menu'
JOIN wp_term_relationships tr ON tr.term_taxonomy_id = tt.term_taxonomy_id
JOIN wp_posts p ON p.ID = tr.object_id AND p.post_type = 'nav_menu_item' AND p.post_status = 'publish'
LEFT JOIN wp_postmeta pm_url ON pm_url.post_id = p.ID AND pm_url.meta_key = '_menu_item_url'
LEFT JOIN wp_postmeta pm_type ON pm_type.post_id = p.ID AND pm_type.meta_key = '_menu_item_type'
LEFT JOIN wp_postmeta pm_obj ON pm_obj.post_id = p.ID AND pm_obj.meta_key = '_menu_item_object'
LEFT JOIN wp_postmeta pm_obj_id ON pm_obj_id.post_id = p.ID AND pm_obj_id.meta_key = '_menu_item_object_id'
LEFT JOIN wp_posts target ON target.ID = CAST(pm_obj_id.meta_value AS UNSIGNED)
ORDER BY t.slug, p.menu_order;
```
Map the grouped rows into a `WpDbExportBundle` (`{ kitPost, posts, globalTemplates, navMenus, seoPlugin: "rank-math", canonicalOrigin }`) and pass it to `extractFromWpDbBundle(bundle, { resolveMediaUrl, resolveHref })`.

> **Never commit raw SQL dumps or `wp_users` exports** (`*.sql`, `wp-config.php` are gitignored). Pass the export bundle through `extractFromWpDbBundle(bundle, { resolveMediaUrl, resolveHref })` via a typed `.ts` script (`bun run ...`) to emit clean JSON under `src/content/elementor/`. `from-wp-db.ts` includes a built-in O(N) PHP-serialize parser for raw phpMyAdmin `_elementor_page_settings` rows and pluggable SEO adapters (`rank-math | yoast | none`).

### Mode B: Read-Only Live Elementor DOM + `post-*.css` Extraction

1. Fetch each live route's HTML via HTTP `GET` only (never submit live forms).
2. Fetch `wp-content/uploads/elementor/css/post-<kitId>.css` and every `post-<id>.css` referenced by the crawled pages, plus any active child theme stylesheet (`wp-content/themes/<child>/style.css`).
3. When scanning live HTML for media URLs, decode HTML entities (`&quot;`, `&#038;`, `&amp;`) and JSON-escaped slashes (`\/`) inside `data-settings` attributes so background slideshows (`background_slideshow_gallery`) are never missed.
4. Run `parseKitFromCss(kitId, kitCss)` and `extractDocumentsFromLiveDom({ slug, html, cssByPostId, kitId, resolveMediaUrl, resolveHref })`.
5. **Flexbox & Grid Containers (`e-con`)**: Modern Elementor 3.16+/4.x sites use Flexbox/Grid Containers driven by CSS custom properties (`--display`, `--flex-direction`, `--justify-content`, `--align-items`, `--gap`, `--width`, `--min-height`, `--e-con-grid-template-columns`, `--background-overlay`). Ensure `.e-con` resets `--container-widget-width: 100%` and `--container-widget-flex-grow: 0` on every container so parent row containers never leak `flex-grow: 1` into nested child containers.
6. **Embedded Templates & Popups**: Sites using `elementor_canvas` with embedded `template` widgets (e.g., sticky hero headers) or Elementor Pro mobile navigation popups (`#elementor-action:action=popup:open...`) should wire `renderTemplate` and `onPopupOpen` on `<ElementorDocumentRenderer />`, and scope `.elementor-sticky` strictly to `sticky_on` breakpoints.
7. **Mode B manual verification items**: check dynamic tags (copyright year, post titles), interactive HTML widgets, filterable multi-galleries (`gallery_type: "multiple"`), nested carousels (`nested-carousel`), hidden conditional form actions, and any broken legacy links on the live WP site.

---

## 3. Validation & Widget Coverage Triage

1. Validate every extracted JSON file against `ElementorKitSchema` and `ElementorDocumentSchema` in unit tests so schema drift fails CI immediately.
2. Generate the mutually exclusive 3-tier coverage report across all deduplicated documents (`pages/*`, `header`, `footer`, `single-*`, `popup`):

   ```ts
   import { createDefaultRegistry } from "@hustle-launch/elementor-react";
   import { generateCoverageReport, formatCoverageReportMarkdown } from "@hustle-launch/elementor-react/coverage";

   const report = generateCoverageReport(allDocuments, createDefaultRegistry());
   console.log(formatCoverageReportMarkdown(report));
   ```
3. **Triage rules**:
   - `implemented`: Registered widget passing Zod validation (target: **100%** for client migrations).
   - `schema-fallback`: Registered widget whose settings failed Zod validation -> fix extractor normalization or widen widget schema.
   - `unregistered`: Not in core 39 registry -> either add generic Elementor widgets to `@hustle-launch/elementor-react`, register site/plugin-specific widgets (`dce-*`, etc.) via `extendRegistry(base, customWidgets)`, or intentionally allow `UnknownWidgetFallback` (which logs once per `(documentId, elementId, widgetType)` and renders sanitized HTML / Mode A extracted text without silent drops).

---

## 4. Media Pipeline & Performance Budget (Lighthouse Mobile >= 95)

1. **Zero hotlinking**: Vendor all used WP media locally (or to R2), strip or vendor any third-party WordPress Gravatar (`secure.gravatar.com`) URLs, and enforce an automated grep/Playwright test proving zero references to `wp-content/uploads/` or `gravatar.com` survive in JSON, CSS, or rendered DOM.
2. **Responsive WebP tiers & build-time dimension manifests**: Generate `480w`, `800w`, and `1400w` WebP variants (`magick -auto-orient -strip -quality 76`), emit exact integer pixel dimensions into `src/content/media-dims.json` (for CLS-free `width`/`height` + responsive `srcSet`), and remove bloated raw camera originals from `public/` (enforcing every asset in `dist/client/` is `< 20 MiB`, safely under Cloudflare Workers' 25 MiB static asset limit).
3. **Video budget, byte-size manifest & 0-byte initial mobile load**:
   - Re-encode all MP4 videos to H.264 `yuv420p` with `-movflags +faststart` and `< 20 MiB`; strip audio (`-an`) from muted ambient loops.
   - Generate `< 70 KiB` WebP posters (`480w` + full) for every video, emit exact MP4 byte lengths into `src/content/video-sizes.json` (required by the Worker `206 Partial Content` / `HEAD` `FixedLengthStream` handler because `env.ASSETS` omits `Content-Length`), and record exact aspect ratios (`16:9` vs portrait `9:16`) in `media-manifest.ts`.
   - `VideoFacade` renders only a lazy WebP poster `<img>` with integer `width`/`height` on initial SSR/mobile load (0 bytes `.mp4`), mounting `<video>` on user click or desktop `IntersectionObserver`.
4. **Web Fonts & Dead-Asset Audit**:
   - Audit client web fonts (Google Fonts, Adobe Fonts, Elementor Custom Fonts `.woff2`) and self-host subsets with `font-display: swap` + preloads (or use system fonts where the live site uses system Helvetica/Arial).
   - Prune unreferenced raw images/originals from `public/` and assert in tests that every media URL referenced in JSON exists on disk.

---

## 5. Host Application Integration

1. **Tailwind v4 & Cascade Layers (`src/styles/app.css`)**:

   ```css
   @import "tailwindcss";
   @import "@hustle-launch/elementor-react/styles.css";
   /* In a monorepo workspace: */
   @source "../../packages/elementor-react/src";
   /* Once installed from npm/git as a standalone package, point @source at dist instead: */
   /* @source "../node_modules/@hustle-launch/elementor-react/dist"; */
   @layer properties, theme, base, components, utilities, elementor-overrides;
   ```
2. **shadcn/ui Primitive Seam**: Pass host `Button`, `Card`, `Input`, `Textarea`, `Checkbox`, `Label`, `Separator`, `Sheet`, `Dialog`, `Accordion`, `Tabs` into `createDefaultRegistry({ components })`.
3. **Router, Media & Forms**:
   - Wire TanStack Router `<Link>` into `LinkComponent` and set `trailingSlash: "always"` (or match the source site's URL convention).
   - Pass host `resolveMedia` and `resolveHref` into `<ElementorDocumentRenderer />`.
   - Wire `onFormSubmit` and `getFormToken` to TanStack Start `createServerFn` handlers backed by **Convex** (`convex-helpers/server/zod4`, `zodOutputToConvexFields`, `zCustomMutation` with server-only `CONVEX_INGEST_SECRET` + atomic `by_ipHash` sliding-window rate limit) and **Resend** (write-ahead Convex persist -> HTML-escaped Resend -> status patch; fail-closed `FORM_DELIVERY_MODE=test` outside production).
4. **SEO, Redirects & Worker Entry (`src/server.ts`)**:
   - Single-hop 301 canonicalizer (`http -> https`, canonical host, trailing slash) + legacy Rank Math/WP sitemap & post redirects (`/sitemap_index.xml`, `/page-sitemap.xml`, etc. -> `/sitemap.xml`, `/?p=...`).
   - Delete any static `public/sitemap.xml` so dynamic `sitemap[.]xml.ts` is never shadowed.
   - Host-aware `/robots.txt` + `X-Robots-Tag: noindex, nofollow` on `*.workers.dev` preview hosts.
   - Route-scoped `\u003c`-escaped JSON-LD (`HomeAndConstructionBusiness`/`LocalBusiness` + `WebSite` globally; `Service` + `BreadcrumbList` only on service pages).
   - Safari/iOS `206 Partial Content` `ReadableStream` Range handler for `/videos/*` via `"assets": { "binding": "ASSETS", "run_worker_first": ["/videos/*", ...] }`.
5. **Varlock & Observability**:
   - Configure `.env.schema` with `# @defaultSensitive=true`, `# @defaultRequired=true`, `# @currentEnv=$VITE_APP_ENV`. Mark public/short server config (`FORM_DELIVERY_MODE`, `CLIENT_RECIPIENT_EMAIL`, `RESEND_FROM_EMAIL`) as `@sensitive=false @dynamic` to avoid Varlock `@preventLeaks` SSR 500s while keeping `TEST_RECIPIENT_EMAIL` and all API keys/tokens `@sensitive=true`.
   - Configure `wrangler.jsonc` with `compatibility_flags: ["nodejs_compat"]`, `compatibility_date >= "2025-04-01"`, and `"assets": { "binding": "ASSETS", "run_worker_first": [...] }`.
   - Use `varlockCloudflareVitePlugin({ viteEnvironment: { name: "ssr" } })` in `vite.config.ts` (never duplicate bare `cloudflare()`), deploy via `varlock-wrangler deploy`, and never create a local `.dev.vars`.
   - Wrap `src/server.ts` with `@sentry/cloudflare`; defer client `@sentry/react` and `posthog-js` via post-load `requestIdleCallback` dynamic `import()`.

---

## 6. Verification & Zero-Downtime Cutover Checklist

1. **Preview Deploy**: Deploy Stage 1 (`workers_dev: true`, no custom domains, `FORM_DELIVERY_MODE=test`, `X-Robots-Tag: noindex, nofollow`) via `varlock-wrangler deploy`.
2. **Parity Screenshots**: Capture live WP vs Cloudflare preview at desktop (`1280x800`) and mobile (`430x932`) with `animations: "disabled"`, verifying zero horizontal overflow (`scrollWidth <= innerWidth`) and reviewing every page side-by-side against any intentional-delta allowlist.
3. **Lighthouse & Forms**:
   - Verify Lighthouse Mobile **>= 95** and **0 bytes of `.mp4`** on initial load.
   - Submit test contact & feedback leads on preview; confirm Convex persistence and Resend delivery **exclusively to the developer test inbox** (never the client).
4. **Pre-Cutover DNS & Email Safety**:
   - Add domain to Cloudflare (if not already present) and pre-create **all** live DNS records with `proxied: false`: transitional `A @` and `A www` -> old origin (zero NXDOMAIN/HSTS gap during NS propagation!), `MX`, `A mail`/`webmail`/`cpanel`/`whm`/`ftp`/`autoconfig`/`autodiscover`/`cpcalendars`/`cpcontacts`/`webdisk`, exact SPF `TXT`, `default._domainkey` DKIM, and all CalDAV/CardDAV/Autodiscover `SRV` + `TXT "path=/"` records (repointing any apex-targeted SRV/FTP records to DNS-only origin hostnames).
   - Verify DNSSEC `DS` is absent at registrar, check any restrictive `CAA` DNS records (which can block Cloudflare Universal SSL issuance), set SSL/TLS to `Full (strict)`, verify the Resend sender domain SPF/DKIM, promote Convex (`bunx convex deploy --yes`) + set production `CONVEX_INGEST_SECRET`, and verify every DNS record directly against assigned Cloudflare NS (`dig @<cf-ns>`).
5. **Cutover & Two-Tier Rollback**:
   - Switch registrar NS to Cloudflare; wait until zone & Universal SSL edge certs are `Active`.
   - Atomically attach Worker Custom Domains (`override_existing_dns_record: true`), verify `200`/`301` + HTTPS + mail DNS, then deploy with `FORM_DELIVERY_MODE=production` via `varlock-wrangler deploy`.
   - **Keep the WordPress origin untouched as rollback (and active if it hosts email!)**:
     - _Tier 1 Fast Rollback (~5 min)_: Detach Worker Custom Domains, restore `A @`/`A www` -> origin (`proxied: false` while origin cert is valid, or Cloudflare `Full` temporarily during AutoSSL renewal), and redeploy with `FORM_DELIVERY_MODE=test`.
     - _Tier 2 Full Rollback_: Restore original registrar nameservers.

---

## 7. Extracting `@hustle-launch/elementor-react` to a Standalone Repo

`packages/elementor-react/` is intentionally zero-coupled to any host app:

1. Copy `packages/elementor-react/` into its own repository (e.g., `Hustle-Launch/elementor-react`).
2. Add a build step (`tsdown` or `vp pack`) emitting ESM + `.d.ts` into `dist/` and update `exports` + `"private": false` if publishing to npm/GitHub Packages.
3. Replace `"@hustle-launch/elementor-react": "workspace:*"` in client sites with the published version or git dependency.
4. Keep `MIGRATION-PLAYBOOK.md` and `tests/pipeline.test.ts` inside the package repo so every future WordPress/Elementor migration inherits the exact same tested pipeline.
