# Jennings Custom Homes

WordPress ops checklist. Not a Next rebuild. This repo gitignores the entire WP tree. Live product is still the Bluehost account.

Live 1:1 pass: **2026-09-09**. HEAD that claimed "Launched": `ad1f91f` (2024-06-06).

## Host

- NS: `ns1.bluehost.com` / `ns2.bluehost.com`
- Web A (apex + www): `75.98.174.238` (PTR `*.static.a2webhosting.com`, ASN A2HOSTING / Newfold)
- Mail / cPanel / webmail A: `50.87.199.144` (`box2356.bluehost.com`)
- Stack: LiteSpeed, PHP 8.3.33, WordPress 7.1, Hello Elementor 3.5.1, child `jch` 2.0.0, Elementor 4.2.4, Elementor Pro 3.24.4
- TLS remote: Let's Encrypt YR1, expires 2026-11-29. Sucuri TLS **A**.
- TLS from Spectrum/Charter CUJO networks: HTTP 302 to a CloudFront/S3 "Suspicious Site Blocked" page (`server: AmazonS3`, 1621 bytes). Port 443 answers HTTP, so local `curl` dies with `SSL_ERROR_WRONG_VERSION_NUMBER`. That is the ISP, not a dead cert.

No DNS cutover from this pass. Bluehost nameservers are not a one-command we can run.

## Checklist vs live

[x] Design a new website following a malware infection due to a lack of security on Bluehost
Live WP/Elementor site exists. Home slug is still `sample-page`.

[x] Look for CSS clean up opportunities
Cannot verify in wp-admin. No credentials in this repo.

[x] Optimize WP settings
Site serves. `xmlrpc.php` 403. `/wp-json/wp/v2/users` still enumerates `jenningscustomhomes`.

[x] Point cname
www is an **A** to `75.98.174.238`, not a CNAME. Apex same IP. Fine for this host.

[-] Setup Analytics
`G-85CPJ4D64C` injects on about / process / projects / contact / blog / privacy / thank-you / 404.
Homepage HTML does **not**.

[-] Setup rankmath
No rank-math assets, no `sitemap_index.xml`. `robots.txt` points at core `wp-sitemap.xml` (200). Footer still links `/sitemap.xml` (404). Sucuri flags that 404.

[-] Connect socials
Footer Facebook / Instagram / Youtube / Store hrefs loop to the current page.

[-] Setup trustindex reviews
No widget on the site. TrustIndex.io profile now has **3 reviews** (2024 note "client does not have any reviews" is stale).

[x] Setup + test form actions
Elementor form is on home + contact (name / phone / email / message → `/thank-you/`). Submit not re-tested this pass.

[-] Optimize SPF
Record exists:
`v=spf1 a mx include:websitewelcome.com include:jch.hustlelaunch.com include:mi3-ts103.a2hosting.com include:www.jenningscustomhomes.com include:jenningscustomhomes.com ip4:75.98.174.68 ~all`
Self-include of the apex. `jch.hustlelaunch.com` has no SPF TXT. `ip4:75.98.174.68` is not the live A (`238`). Leftover HostGator `websitewelcome.com`. DMARC `p=none`.

[-] Send login details
Still open. `https://www.jenningscustomhomes.com/wp-login.php` is live. This repo has no credentials.

## Open on the WordPress site (need wp-admin)

- About → Partners is still Elementor lorem ipsum (`Lorem ipsum dolor sit amet…`).
- Privacy policy still says the site URL is `https://jch.hustlelaunch.com`.
- Homepage missing GA.
- Social hrefs.
- TrustIndex widget.
- Rank Math / `/sitemap.xml`.
- Spectrum CUJO still treats the hostname as unsafe. Remote scanners (Sucuri 2026-09-09) do not find active malware. Old spam paths `/st/` `/ps/` `/si/` are 404.

## NEED_WP_UPLOADS

**no.** There is no rebuild in this repo. Uploads already live on the WP box under `/wp-content/uploads/`.
