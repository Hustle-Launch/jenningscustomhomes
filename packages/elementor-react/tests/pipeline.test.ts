import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { formatCoverageReportMarkdown, generateCoverageReport } from "../src/coverage";
import {
  extractDocumentsFromLiveDom,
  extractFromWpDbBundle,
  parseKitFromCss,
  parsePhpSerialized,
} from "../src/extract";
import { createDefaultRegistry, extendRegistry } from "../src/registry/default-registry";
import { sanitizeElementorCss, sanitizeElementorHtml } from "../src/registry/sanitize";
import { ElementorDocumentRenderer } from "../src/renderer/ElementorDocumentRenderer";
import { ElementorDocumentSchema } from "../src/schemas/document";
import { ElementorKitSchema, resolveGlobalToken } from "../src/schemas/kit";
import {
  ElementorBoolSchema,
  normalizeAndValidateUrl,
  parseSafeCustomAttributes,
  ScopedCssRuleSchema,
} from "../src/schemas/primitives";
import { KNOWN_WIDGET_TYPES, normalizeWidgetTypeAndSkin } from "../src/schemas/widgets";
import { buildDocumentScopedCss } from "../src/styling/style-mapper";
import { buildKitRootVariablesCss, buildTailwindThemeBridgeSnippet } from "../src/styling/tokens";

describe("@hustle-launch/elementor-react schemas & coercions", () => {
  test("coerces Elementor PHP-JSON booleans including yes/on/1/0/off/empty/null", () => {
    expect(ElementorBoolSchema.parse("yes")).toBe(true);
    expect(ElementorBoolSchema.parse("on")).toBe(true);
    expect(ElementorBoolSchema.parse("1")).toBe(true);
    expect(ElementorBoolSchema.parse(1)).toBe(true);
    expect(ElementorBoolSchema.parse("")).toBe(false);
    expect(ElementorBoolSchema.parse("off")).toBe(false);
    expect(ElementorBoolSchema.parse("0")).toBe(false);
    expect(ElementorBoolSchema.parse(0)).toBe(false);
    expect(ElementorBoolSchema.parse(null)).toBe(false);
  });

  test("normalizes double-scheme URLs and blocks dangerous & protocol-relative URLs", () => {
    expect(normalizeAndValidateUrl("http://https://example.com/about/")).toBe(
      "https://example.com/about/",
    );
    expect(normalizeAndValidateUrl("//evil.com/phish")).toBe("");
    expect(normalizeAndValidateUrl("java\tscript:alert(1)")).toBe("");
    expect(normalizeAndValidateUrl("data:text/html,<script>alert(1)</script>")).toBe("");
    expect(normalizeAndValidateUrl("mailto:test@example.com", { allowMailTelHash: false })).toBe(
      "",
    );
    expect(normalizeAndValidateUrl("mailto:test@example.com", { allowMailTelHash: true })).toBe(
      "mailto:test@example.com",
    );
    expect(normalizeAndValidateUrl("/about/")).toBe("/about/");
  });

  test("allowlists LinkSchema custom_attributes and strips event handlers", () => {
    const attrs = parseSafeCustomAttributes(
      "data-track|cta,onclick|alert(1),style|color:red,aria-label|Call us",
    );
    expect(attrs).toEqual({ "data-track": "cta", "aria-label": "Call us" });
  });

  test("parses PHP empty arrays [] as empty settings objects and supports nested widget elements", () => {
    const parsed = ElementorDocumentSchema.parse({
      documentId: "wp-page:42",
      postId: 42,
      slug: "sample",
      title: "Sample",
      docType: "wp-page",
      kitId: 5,
      sourceMode: "wp-db",
      pageSettings: [],
      seo: [],
      elements: [
        {
          id: "sec1",
          elType: "section",
          settings: [],
          elements: [
            {
              id: "col1",
              elType: "column",
              settings: [],
              elements: [
                {
                  id: "wid1",
                  elType: "widget",
                  widgetType: "nested-tabs",
                  settings: [],
                  elements: [
                    {
                      id: "con1",
                      elType: "container",
                      settings: [],
                      elements: [],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    expect(parsed.elements[0]?.elType).toBe("section");
    expect(parsed.pageSettings.template).toBe("default");
  });

  test("rejects invalid element IDs that could break out of [data-el-id] selectors", () => {
    expect(() =>
      ElementorDocumentSchema.parse({
        documentId: "wp-page:99",
        postId: 99,
        slug: "bad",
        title: "Bad",
        docType: "wp-page",
        kitId: 1,
        sourceMode: "wp-db",
        pageSettings: {},
        seo: {},
        elements: [{ id: 'abc"]</style><script>', elType: "section", settings: {}, elements: [] }],
      }),
    ).toThrow();
  });

  test("resolves __globals__ references against ElementorKit and blocks var() breakout", () => {
    const kit = ElementorKitSchema.parse({
      kitId: 5,
      system_colors: [
        { _id: "accent", title: "Accent", color: "#2563EB" },
        { _id: "evil", title: "Evil", color: '#000) url("https://evil.example/x")' },
      ],
      button_border_radius: { unit: "px", top: "4", right: "4", bottom: "4", left: "4" },
      heading_sizes: [],
      body_font_size: { size: null, unit: "px" },
    });
    expect(resolveGlobalToken("globals/colors?id=accent", kit)).toBe(
      "var(--e-global-color-accent, #2563EB)",
    );
    expect(resolveGlobalToken("globals/colors?id=evil", kit)).toBe("var(--e-global-color-evil)");
    expect(kit.button_border_radius).toBe("4px");
    expect(kit.body_font_size).toBe("18px");

    const kitFromPhpObj = ElementorKitSchema.parse({
      kitId: 6,
      system_colors: { "1": { _id: "primary", title: "Primary", color: "#111111" } },
    });
    expect(kitFromPhpObj.system_colors.length).toBe(1);
    expect(kitFromPhpObj.system_colors[0]?._id).toBe("primary");
  });

  test("normalizes widgetType and skin identically for Mode A and Mode B", () => {
    expect(normalizeWidgetTypeAndSkin("heading.default")).toEqual({
      widgetType: "heading",
      skin: "default",
    });
    expect(normalizeWidgetTypeAndSkin("post-comments.theme_comments")).toEqual({
      widgetType: "post-comments",
      skin: "theme_comments",
    });
    expect(normalizeWidgetTypeAndSkin("heading", "default")).toEqual({
      widgetType: "heading",
      skin: "default",
    });
  });
});

describe("HTML & CSS allowlist sanitizers", () => {
  test("drops script/style/svg/iframe subtrees, strips on* & javascript: URLs, enforces noopener noreferrer", () => {
    const dirty =
      '<p onclick="alert(1)">Hello <a href="javascript:alert(1)">bad</a> <a href="https://example.com" target="_blank">good</a><script>evil()</script><svg onload="x()"><path d="M0"/></svg><img src="mailto:a@b.com" onerror="x()"><img src="/images/a.webp" alt="ok"></p>';
    const clean = sanitizeElementorHtml(dirty);
    expect(clean).not.toContain("onclick");
    expect(clean).not.toContain("javascript:");
    expect(clean).not.toContain("evil()");
    expect(clean).not.toContain("<svg");
    expect(clean).not.toContain("mailto:a@b.com");
    expect(clean).toContain('href="https://example.com/"');
    expect(clean).toContain('rel="noopener noreferrer"');
    expect(clean).toContain('src="/images/a.webp"');
  });

  test("blocks CSS escape bypasses, </style> breakouts, and protocol-relative urls", () => {
    expect(sanitizeElementorCss("@\\69 mport url('https://evil.com/x.css');")).toBe("");
    expect(
      sanitizeElementorCss("color: red;</sty</stylele><script>alert(1)</script>"),
    ).not.toContain("<");
    expect(sanitizeElementorCss("background-image: url(//evil.com/x.png);")).toBe("");
    expect(
      sanitizeElementorCss("selector img { filter: invert(); }", { elementId: "abc123" }),
    ).toBe('[data-el-id="abc123"] img { filter: invert(); }');
  });
});

describe("Mode A & Mode B extraction parity + 3-tier coverage", () => {
  test("parses PHP-serialized Elementor page settings cleanly", () => {
    const serialized = 'a:2:{s:8:"template";s:16:"elementor_canvas";s:10:"hide_title";s:3:"yes";}';
    expect(parsePhpSerialized(serialized)).toEqual({
      template: "elementor_canvas",
      hide_title: "yes",
    });
  });

  test("Mode A (WP DB) and Mode B (Live DOM + CSS) produce structurally compatible documents", () => {
    const dbResult = extractFromWpDbBundle({
      kitPost: {
        ID: 5,
        post_name: "default-kit",
        post_title: "Default Kit",
        post_type: "elementor_library",
        post_status: "publish",
        meta: {
          _elementor_page_settings:
            'a:1:{s:13:"system_colors";a:1:{i:0;a:3:{s:3:"_id";s:6:"accent";s:5:"title";s:6:"Accent";s:5:"color";s:7:"#2563EB";}}}',
        },
      },
      posts: [
        {
          ID: 10,
          post_name: "about",
          post_title: "About",
          post_type: "page",
          post_status: "publish",
          meta: {
            _elementor_data: JSON.stringify([
              {
                id: "sec1",
                elType: "section",
                settings: { layout: "boxed" },
                elements: [
                  {
                    id: "col1",
                    elType: "column",
                    settings: { _column_size: 100 },
                    elements: [
                      {
                        id: "hd1",
                        elType: "widget",
                        widgetType: "heading",
                        settings: { title: "About Us", header_size: "h1" },
                        elements: [],
                      },
                    ],
                  },
                ],
              },
            ]),
          },
        },
      ],
    });

    const liveHtml = `<!doctype html><html><head><title>About - Site</title></head><body>
      <div data-elementor-type="wp-page" data-elementor-id="10">
        <section class="elementor-section elementor-section-boxed" data-id="sec1" data-element_type="section">
          <div class="elementor-container">
            <div class="elementor-column elementor-col-100" data-id="col1" data-element_type="column">
              <div class="elementor-widget-wrap">
                <div class="elementor-widget elementor-widget-heading" data-id="hd1" data-element_type="widget" data-widget_type="heading.default">
                  <div class="elementor-widget-container"><h1 class="elementor-heading-title">About Us</h1></div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </body></html>`;

    const domDocs = extractDocumentsFromLiveDom({
      slug: "about",
      html: liveHtml,
      cssByPostId: {
        10: ".elementor-10 .elementor-element.elementor-element-hd1 .elementor-heading-title{color:#000000;}",
      },
      kitId: 5,
    });

    const dbWidget = dbResult.documents[0]?.elements[0]?.elements[0]?.elements[0];
    const domWidget = domDocs[0]?.elements[0]?.elements[0]?.elements[0];
    expect(dbWidget?.elType).toBe("widget");
    expect(domWidget?.elType).toBe("widget");
    if (dbWidget?.elType === "widget" && domWidget?.elType === "widget") {
      expect(dbWidget.widgetType).toBe(domWidget.widgetType);
      expect(dbWidget.skin).toBe(domWidget.skin);
      expect(dbWidget.settings.title).toBe(domWidget.settings.title);
      expect(dbWidget.settings.header_size).toBe(domWidget.settings.header_size);
    }

    const kit = parseKitFromCss(
      5,
      ".elementor-kit-5{--e-global-color-accent:#2563EB;font-size:18px;}",
    );
    expect(kit.system_colors.find((c) => c._id === "accent")?.color).toBe("#2563EB");
  });

  test("computes mutually exclusive 3-tier coverage and strips hero background-image from scoped CSS", () => {
    const doc = ElementorDocumentSchema.parse({
      documentId: "wp-page:20",
      postId: 20,
      slug: "demo",
      title: "Demo",
      docType: "wp-page",
      kitId: 5,
      sourceMode: "live-dom",
      pageSettings: {},
      seo: {},
      elements: [
        {
          id: "hero1",
          elType: "section",
          settings: { background_image: { url: "/images/hero.webp" }, promote_hero_image: true },
          scopedCss: [
            {
              selector: '[data-el-id="hero1"]',
              declarations: 'background-image: url("/images/hero.webp"); color: #fff;',
            },
          ],
          elements: [
            {
              id: "c1",
              elType: "column",
              settings: { _column_size: 100 },
              elements: [
                {
                  id: "w1",
                  elType: "widget",
                  widgetType: "heading",
                  settings: { title: "Hi" },
                  elements: [],
                },
                {
                  id: "w2",
                  elType: "widget",
                  widgetType: "heading",
                  settings: { title: 12345 },
                  elements: [],
                },
                {
                  id: "w3",
                  elType: "widget",
                  widgetType: "third-party-custom",
                  settings: {},
                  rawHtml: "<p>Hi</p>",
                  elements: [],
                },
              ],
            },
          ],
        },
      ],
    });

    const registry = extendRegistry(createDefaultRegistry(), {});
    // Deduplication check: passing doc twice still counts 1 document and 3 instances
    const report = generateCoverageReport([doc, doc], registry);
    expect(report.documentsAnalyzed).toBe(1);
    expect(report.totalInstances).toBe(3);
    expect(report.implementedInstances).toBe(1);
    expect(report.schemaFallbackInstances).toBe(1);
    expect(report.unregisteredInstances).toBe(1);
    expect(
      report.implementedInstances + report.schemaFallbackInstances + report.unregisteredInstances,
    ).toBe(report.totalInstances);
    expect(report.implementedTypes + report.schemaFallbackTypes + report.unregisteredTypes).toBe(
      report.uniqueWidgetTypes,
    );
    expect(report.nonImplementedLocations.length).toBe(2);

    // Prototype-unsafe widgetType ("toString", "constructor") must classify as unregistered
    const protoDoc = ElementorDocumentSchema.parse({
      documentId: "wp-page:99",
      postId: 99,
      slug: "proto",
      title: "Proto",
      docType: "wp-page",
      sourceMode: "wp-db",
      elements: [
        {
          id: "proto1",
          elType: "widget",
          widgetType: "toString",
          settings: {},
          elements: [],
        },
      ],
    });
    const protoReport = generateCoverageReport([protoDoc], registry);
    expect(protoReport.unregisteredInstances).toBe(1);
    expect(protoReport.implementedInstances).toBe(0);

    const css = buildDocumentScopedCss(doc, { promotedHeroSectionIds: new Set(["hero1"]) });
    expect(css).not.toContain("background-image");
    expect(css).toContain("color: #fff");
  });

  test("blocks backslash protocol-relative URLs, malformed http:, rel-before-target bypass, and CSS escape/url bypasses", () => {
    expect(normalizeAndValidateUrl("/\\evil.com")).toBe("");
    expect(normalizeAndValidateUrl("http:javascript:alert(1)")).toBe("");
    expect(normalizeAndValidateUrl("http://https://https://example.com/a")).toBe(
      "https://example.com/a",
    );
    expect(normalizeAndValidateUrl("#section", {})).toBe("#section");

    const relFirst = sanitizeElementorHtml(
      '<a rel="nofollow" target="_blank" href="https://example.com">Hi</a>',
    );
    expect(relFirst).toContain("noopener");
    expect(relFirst).toContain("noreferrer");
    expect(relFirst).toContain("nofollow");

    expect(sanitizeElementorCss('@\\69\r\nmport url("https://evil.com/x.css");')).toBe("");
    expect(sanitizeElementorCss('background: \\75 rl("//evil.com/x.png");')).toBe("");
    expect(sanitizeElementorCss("color: red; } body { display: none")).toBe("");
    expect(sanitizeElementorCss(".my-selector { color: red; }", { elementId: "abc" })).toContain(
      ".my-selector",
    );

    // Block CSS Syntax Level 3 <bad-string-token>, unclosed comments, identifier escapes, src()/image(), escaped quote in url()
    expect(
      sanitizeElementorCss(
        '.x { content: "\n} } body { display: none !important; } .y { content: " }',
      ),
    ).toBe("");
    expect(sanitizeElementorCss("color: blue; /* unclosed comment")).toBe("");
    expect(sanitizeElementorCss(".a\\{ { } } body { display: none; }")).toBe("");
    expect(sanitizeElementorCss('.a { background: src("//evil.com/x.png"); }')).toBe("");
    expect(sanitizeElementorCss('.a { background: image("//evil.com/x.png"); }')).toBe("");
    expect(
      sanitizeElementorCss(
        '.a { background: url("https://a.com/\\" ) } } body { x: 1; } .b { x: "); }',
      ),
    ).toBe("");
    expect(
      sanitizeElementorCss('.selector { content: "selector"; } selector p { color: red; }', {
        elementId: "w1",
      }),
    ).toBe('.selector { content: "selector"; } [data-el-id="w1"] p { color: red; }');

    // Block string-literal "/*".."*/" comment bypass, unquoted url({) brace breakout, LIFO cross-nesting, and edge newlines
    expect(
      sanitizeElementorCss(
        '.a { content: "/*"; } @import "https://evil.example/x.css"; .b { content: "*/"; }',
      ),
    ).toBe("");
    expect(
      sanitizeElementorCss(
        "selector { background: url(https://example.com/{); } } body { display: none !important; }",
        { elementId: "abc" },
      ),
    ).toBe("");
    expect(sanitizeElementorCss("a { x: ( } ) { color: red; }")).toBe("");
    expect(
      ScopedCssRuleSchema.safeParse({
        selector: '\n[data-el-id="a"]\n',
        declarations: "color: red;",
      }).success,
    ).toBe(false);
    expect(
      ScopedCssRuleSchema.safeParse({
        selector: '[data-el-id="a"]',
        declarations:
          'content: "/*"; background-image: image-set("https://evil.example/x.png" 1x); content: "*/";',
      }).success,
    ).toBe(false);
    expect(
      ScopedCssRuleSchema.safeParse({
        selector: '[data-el-id="a"]',
        declarations:
          "background: url(https://a.com/*); } body { display: none; } .x { background: url(*/);",
      }).success,
    ).toBe(false);

    // Block unscoped comma/trailing/spoofed custom_css and scopedCss rules in buildDocumentScopedCss
    const spoofDoc = ElementorDocumentSchema.parse({
      documentId: "wp-page:88",
      postId: 88,
      slug: "spoof",
      title: "Spoof",
      docType: "wp-page",
      sourceMode: "wp-db",
      elements: [
        {
          id: "w88",
          elType: "widget",
          widgetType: "heading",
          settings: {
            title: "Hi",
            custom_css: "selector { color: red; } body { display: none !important; }",
          },
          scopedCss: [
            { selector: '[data-el-id="w88"], body', declarations: "color: blue;" },
            { selector: "body:not([title='[data-el-id=\"w88\"]'])", declarations: "color: green;" },
            { selector: ':-webkit-any(body, [data-el-id="w88"])', declarations: "color: purple;" },
            {
              selector: 'body:nth-child(n of *, [data-el-id="w88"])',
              declarations: "color: orange;",
            },
          ],
          elements: [],
        },
        {
          id: "w89",
          elType: "widget",
          widgetType: "heading",
          settings: {
            title: "Nest",
            custom_css: "selector { body:has(&) { display: none !important; } }",
          },
          elements: [],
        },
        {
          id: "w90",
          elType: "widget",
          widgetType: "heading",
          settings: {
            title: "BadMedia",
            custom_css: '@media "bad" { selector { color: red; } }',
          },
          elements: [],
        },
        {
          id: "s91",
          elType: "section",
          settings: {
            shape_divider_top: "mountains",
            shape_divider_top_height_mobile: { size: "", unit: "px" },
          },
          elements: [],
        },
      ],
    });
    expect(buildDocumentScopedCss(spoofDoc)).toBe("");

    // ScopedCssRuleSchema rejects comment breakouts, at-rules, and nested braces in declarations
    expect(ScopedCssRuleSchema.safeParse({ selector: "/*", declarations: "*/" }).success).toBe(
      false,
    );
    expect(
      ScopedCssRuleSchema.safeParse({
        selector: '[data-el-id="a"]',
        declarations: "color: red; } body { display: none;",
      }).success,
    ).toBe(false);
    expect(
      ScopedCssRuleSchema.safeParse({
        selector: '[data-el-id="a"]',
        declarations: "color: red;",
        media: "all /*",
      }).success,
    ).toBe(false);
  });

  test("Mode A PHP O: UTF-8 objects, truncated payloads, Yoast ogImage, Global Widgets & Mode B icons/globals/br", () => {
    const phpObj = 'O:5:"Clé1":2:{s:6:"\0*\0foo";s:3:"bar";s:3:"inf";d:INF;}';
    expect(parsePhpSerialized(phpObj)).toEqual({ foo: "bar", inf: Number.POSITIVE_INFINITY });
    expect(parsePhpSerialized('a:2:{s:1:"a";s:1:"1";')).toEqual({});

    const wpRes = extractFromWpDbBundle(
      {
        seoPlugin: "yoast",
        canonicalOrigin: "https://example.com",
        globalTemplates: {
          77: {
            ID: 77,
            post_name: "cta",
            post_title: "CTA",
            post_type: "elementor_library",
            post_status: "publish",
            meta: {
              _elementor_data: JSON.stringify([
                {
                  id: "gw1",
                  elType: "widget",
                  widgetType: "button",
                  settings: { text: "Call", link: { url: "https://old.example.com/contact" } },
                  elements: [],
                },
              ]),
            },
          },
        },
        posts: [
          {
            ID: 2,
            post_name: "services",
            post_title: "Services",
            post_type: "page",
            post_status: "publish",
            meta: {
              "_yoast_wpseo_opengraph-image": "https://old.example.com/wp-content/uploads/hero.jpg",
              _elementor_data: JSON.stringify([
                {
                  id: "gref1",
                  elType: "widget",
                  widgetType: "global",
                  templateID: "77",
                  settings: {},
                  elements: [],
                },
              ]),
            },
          },
        ],
      },
      {
        resolveMediaUrl: (u) =>
          u.replace("https://old.example.com/wp-content/uploads/", "/images/opt/"),
        resolveHref: (u) => u.replace("https://old.example.com", ""),
      },
    );
    expect(wpRes.documents[0]?.seo.ogImage).toBe("/images/opt/hero.jpg");
    const firstEl = wpRes.documents[0]?.elements[0];
    expect(firstEl?.elType).toBe("widget");
    if (firstEl?.elType === "widget") {
      expect(firstEl.globalTemplateId).toBe(77);
      expect((firstEl.settings.link as { url?: string })?.url).toBe("/contact");
    }

    const html = `<!doctype html><html><head><title>Demo</title></head><body>
      <div data-elementor-type="wp-page" data-elementor-id="42">
        <section class="elementor-section" data-id="s1" data-element_type="section">
          <div class="elementor-container">
            <div class="elementor-column elementor-col-100" data-id="c1" data-element_type="column">
              <div class="elementor-widget-wrap">
                <div class="elementor-widget elementor-widget-icon" data-id="ic1" data-element_type="widget" data-widget_type="icon.default">
                  <div class="elementor-widget-container"><div class="elementor-icon"><svg class="e-font-icon-svg e-fas-hard-hat"></svg></div></div>
                </div>
                <div class="elementor-widget elementor-widget-icon-list elementor-global-39" data-id="il1" data-element_type="widget" data-widget_type="icon-list.default">
                  <div class="elementor-widget-container"><ul><li class="elementor-icon-list-item"><span class="elementor-icon-list-text">Line A<br>Line B</span></li></ul></div>
                </div>
                <div class="elementor-widget elementor-widget-animated-headline" data-id="ah1" data-element_type="widget" data-widget_type="animated-headline.default" data-settings='{"headline_style":"rotate","rotating_text":"Alpha\\nBeta"}'>
                  <div class="elementor-widget-container"><h2 class="elementor-headline"><span class="elementor-headline-plain-text">Serving</span><span class="elementor-headline-dynamic-text">Alpha</span></h2></div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </body></html>`;
    const modeB = extractDocumentsFromLiveDom({
      slug: "demo",
      html,
      cssByPostId: {
        42: '.elementor-42 .elementor-element.elementor-global-39 .elementor-icon-list-icon{--e-icon-list-icon-size:14px;} .elementor-42 .elementor-element.elementor-element-c1.elementor-column.elementor-element[data-element_type="column"] > .elementor-widget-wrap.elementor-element-populated{align-content:center;}',
      },
      kitId: 5,
    });
    const col = modeB[0]?.elements[0]?.elements[0];
    expect(col?.scopedCss[0]?.selector).toBe('[data-el-id="c1"] > [data-el-part="column-wrap"]');
    expect(modeB[0]?.scopedCss[0]?.selector).toBe(
      '[data-el-global="39"] .elementor-icon-list-icon',
    );
    const widgets = col?.elements ?? [];
    expect(widgets[0]?.elType === "widget" && widgets[0].settings.icon_name).toContain(
      "e-fas-hard-hat",
    );
    expect(
      widgets[1]?.elType === "widget" &&
        (widgets[1].settings.icon_list as Array<{ text: string }>)?.[0]?.text,
    ).toBe("Line A Line B");
    expect(widgets[2]?.elType === "widget" && widgets[2].settings.highlighted_text).toBeUndefined();
  });

  test("Renderer, UnknownWidgetFallback (Mode A + B + schema-invalid), 39 widgets, google_maps traversal, and exact coverage rounding", () => {
    expect(KNOWN_WIDGET_TYPES.length).toBe(39);
    const registry = createDefaultRegistry();
    const kit = ElementorKitSchema.parse({
      kitId: 5,
      system_colors: [{ _id: "accent", title: "Accent", color: "#2563EB" }],
    });
    expect(buildKitRootVariablesCss(kit)).toContain("@layer properties, theme, base");
    expect(buildTailwindThemeBridgeSnippet(kit)).toContain("--color-e-accent:");

    const hundredWidgets = Array.from({ length: 100 }, (_, i) => ({
      id: `w${i}`,
      elType: "widget" as const,
      widgetType: i < 57 ? "heading" : "unregistered-x",
      settings: i < 57 ? { title: "Ok" } : {},
      elements: [],
    }));
    const pctDoc = ElementorDocumentSchema.parse({
      documentId: "wp-page:100",
      postId: 100,
      slug: "pct",
      title: "Pct",
      docType: "wp-page",
      sourceMode: "wp-db",
      elements: hundredWidgets,
    });
    const pctReport = generateCoverageReport([pctDoc], registry);
    expect(pctReport.instanceCoveragePercent).toBe(57);
    expect(formatCoverageReportMarkdown(pctReport)).toContain("## Per-Document Breakdown");

    const unknownEvents: unknown[] = [];
    const renderDoc = ElementorDocumentSchema.parse({
      documentId: "wp-page:77",
      postId: 77,
      slug: "render-test",
      title: "Render Test",
      docType: "wp-page",
      sourceMode: "wp-db",
      elements: [
        {
          id: "sec_mtn",
          elType: "section",
          settings: { shape_divider_bottom: "mountains", shape_divider_bottom_color: "#ffffff" },
          elements: [
            {
              id: "col_mtn",
              elType: "column",
              settings: { _column_size: 100 },
              elements: [
                {
                  id: "unk_a",
                  elType: "widget",
                  widgetType: "custom-mode-a",
                  settings: { title: "Preserved Mode A Title", link: { url: "/safe/" } },
                  elements: [],
                },
                {
                  id: "unk_b",
                  elType: "widget",
                  widgetType: "custom-mode-b",
                  settings: {},
                  rawHtml: "<p>Safe</p><script>alert(1)</script>",
                  elements: [],
                },
                {
                  id: "bad_schema",
                  elType: "widget",
                  widgetType: "heading",
                  settings: { title: 99999 },
                  elements: [],
                },
                {
                  id: "vid1",
                  elType: "widget",
                  widgetType: "video",
                  settings: {
                    hosted_url: { url: "/videos/demo.mp4" },
                    poster: { url: "/images/poster.webp" },
                    controls: true,
                  },
                  elements: [],
                },
                {
                  id: "map1",
                  elType: "widget",
                  widgetType: "google_maps",
                  settings: {
                    embed_url: "https://www.google.com/maps/embed/../../url?q=https://evil.example",
                    address: "123 Main St, Example City",
                  },
                  elements: [],
                },
              ],
            },
          ],
        },
      ],
    });

    const markup = renderToStaticMarkup(
      createElement(ElementorDocumentRenderer, {
        document: renderDoc,
        kit,
        registry,
        pathname: "/render-test/",
        emitKitStyles: true,
        onUnknownWidget: (ev) => unknownEvents.push(ev),
      }),
    );

    expect(markup).toContain("Preserved Mode A Title");
    expect(markup).toContain("<p>Safe</p>");
    expect(markup).not.toContain("<script>alert(1)");
    expect(markup).not.toContain("<video");
    expect(markup).toContain('width="960"');
    expect(markup).toContain('height="540"');
    expect(markup).toContain('data-shape="mountains"');
    expect(markup).not.toContain("evil.example");
    expect(markup).toContain("maps.google.com/maps?q=123");
    expect(unknownEvents.length).toBe(3);
  });
});

describe("Package self-containment boundary", () => {
  test("packages/elementor-react/ contains zero host-app imports or runtime css-tree/node:* leaks", () => {
    const pkgRoot = path.resolve(import.meta.dir, "..");
    const pkgSrc = path.join(pkgRoot, "src");
    const files: string[] = [
      path.join(pkgRoot, "package.json"),
      path.join(pkgRoot, "MIGRATION-PLAYBOOK.md"),
    ];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = path.join(dir, entry);
        if (statSync(full).isDirectory()) walk(full);
        else files.push(full);
      }
    };
    walk(pkgSrc);

    for (const file of files) {
      const content = readFileSync(file, "utf8");
      if (file.startsWith(pkgSrc)) {
        expect(content).not.toMatch(/from\s+["']@\//);
        expect(content).not.toMatch(/from\s+["']@tanstack\//);
        expect(content).not.toMatch(/from\s+["']convex/);
        expect(content).not.toMatch(/from\s+["']resend/);
        expect(content).not.toMatch(/from\s+["']@sentry\//);
        expect(content).not.toMatch(/from\s+["']posthog/);
        expect(content).not.toMatch(/from\s+["']varlock/);
        if (!file.includes("/extract/") && !file.includes("/types/")) {
          expect(content).not.toMatch(/from\s+["']css-tree["']/);
          expect(content).not.toMatch(/from\s+["']node:/);
        }
      }
    }
  });

  test("Mode B Flexbox Containers, nested-carousel, filterable gallery, blockquote, template, and google_maps extraction + render", () => {
    const html = `<!doctype html><html><head><title>Flex Test</title></head><body>
      <div data-elementor-type="wp-page" data-elementor-id="99">
        <div class="elementor-element elementor-element-c1 e-flex e-con-boxed e-con e-parent" data-id="c1" data-element_type="container">
          <div class="e-con-inner">
            <div class="elementor-element elementor-element-nc1 elementor-widget elementor-widget-nested-carousel" data-id="nc1" data-element_type="widget" data-widget_type="nested-carousel.default" data-settings='{"slides_to_show":"2","autoplay":"yes"}'>
              <div class="elementor-widget-container">
                <div class="swiper-slide">
                  <div class="elementor-element elementor-element-s1 e-flex e-con-boxed e-con e-child" data-id="s1" data-element_type="container">
                    <div class="e-con-inner">
                      <div class="elementor-element elementor-element-h1 elementor-widget elementor-widget-heading" data-id="h1" data-element_type="widget" data-widget_type="heading.default">
                        <div class="elementor-widget-container"><h3 class="elementor-heading-title">Slide One</h3></div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div class="elementor-element elementor-element-g1 elementor-widget elementor-widget-gallery" data-id="g1" data-element_type="widget" data-widget_type="gallery.default">
              <div class="elementor-widget-container">
                <div class="elementor-gallery__titles-container">
                  <a class="elementor-gallery-title" data-gallery-index="0">Project A</a>
                </div>
                <div class="elementor-gallery__container">
                  <a class="e-gallery-item" data-e-gallery-tags="0" href="https://example.com/wp-content/uploads/a.jpg" data-elementor-lightbox-title="Photo A"></a>
                </div>
              </div>
            </div>
            <div class="elementor-element elementor-element-bq1 elementor-blockquote--skin-quotation elementor-blockquote--align-center elementor-widget elementor-widget-blockquote" data-id="bq1" data-element_type="widget" data-widget_type="blockquote.default">
              <div class="elementor-widget-container">
                <blockquote class="elementor-blockquote">
                  <p class="elementor-blockquote__content">Built with care.</p>
                  <cite class="elementor-blockquote__author">Sam Builder</cite>
                </blockquote>
              </div>
            </div>
            <div class="elementor-element elementor-element-gm1 elementor-widget elementor-widget-google_maps" data-id="gm1" data-element_type="widget" data-widget_type="google_maps.default">
              <div class="elementor-widget-container">
                <iframe src="https://maps.google.com/maps?q=Example%20City&output=embed" title="Example City"></iframe>
              </div>
            </div>
            <div class="elementor-element elementor-element-tpl1 elementor-widget elementor-widget-template" data-id="tpl1" data-element_type="widget" data-widget_type="template.default">
              <div class="elementor-widget-container">
                <div class="elementor-template">
                  <header data-elementor-type="header" data-elementor-id="17"></header>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </body></html>`;

    const docs = extractDocumentsFromLiveDom({
      slug: "flex-test",
      html,
      cssByPostId: {
        99: ".elementor-99 .elementor-element.elementor-element-c1{--display:flex;--gap:16px;}",
      },
      kitId: 4,
      resolveMediaUrl: (u) => u.replace("https://example.com/wp-content/uploads/", "/images/opt/"),
    });
    const pageDoc = docs.find((d) => d.documentId === "wp-page:99");
    expect(pageDoc).toBeDefined();
    const registry = createDefaultRegistry();
    const cov = generateCoverageReport([pageDoc!], registry);
    expect(cov.instanceCoveragePercent).toBe(100);
    expect(cov.unregisteredInstances).toBe(0);
    expect(cov.schemaFallbackInstances).toBe(0);

    const rendered = renderToStaticMarkup(
      createElement(ElementorDocumentRenderer, {
        document: pageDoc!,
        kit: ElementorKitSchema.parse({ kitId: 4 }),
        registry,
        pathname: "/flex-test/",
        renderTemplate: (id) =>
          createElement("div", { "data-rendered-tpl": String(id) }, "HeaderTpl"),
      }),
    );
    expect(rendered).toContain("e-con-inner");
    expect(rendered).toContain("Slide One");
    expect(rendered).toContain("Project A");
    expect(rendered).toContain("Built with care.");
    expect(rendered).toContain("Sam Builder");
    expect(rendered).toContain("maps.google.com/maps");
    expect(rendered).toContain("HeaderTpl");
  });

  test("parseKitFromCss preserves multi-family quoted font stacks and Mode A container vars / template recursion guard", () => {
    const kit = parseKitFromCss(
      9,
      '.elementor-kit-9 { --e-global-typography-primary-font-family: "Playfair Display", Sans-serif; font-family: "Open Sans", sans-serif; }',
    );
    expect(kit.body_font_family).toBe('"Open Sans",sans-serif');
    expect(kit.system_typography.find((t) => t._id === "primary")?.typography_font_family).toBe(
      '"Playfair Display", Sans-serif',
    );

    const selfRecurDoc = ElementorDocumentSchema.parse({
      documentId: "wp-page:42",
      postId: 42,
      slug: "self-guard",
      title: "Self Guard",
      docType: "wp-page",
      kitId: 9,
      sourceMode: "wp-db",
      elements: [
        {
          id: "con42",
          elType: "container",
          settings: {
            content_width: "boxed",
            boxed_width: { size: 1200, unit: "px" },
            flex_direction: "row",
            sticky_on: ["desktop", "widescreen", "laptop"],
            shape_divider_top: "triangle-asymmetrical",
            shape_divider_top_color: "#ffffff",
            shape_divider_top_height: { size: 60, unit: "px" },
          },
          elements: [
            {
              id: "tpl42",
              elType: "widget",
              widgetType: "template",
              skin: "default",
              settings: { template_id: 42 },
            },
          ],
        },
      ],
    });
    const html = renderToStaticMarkup(
      createElement(ElementorDocumentRenderer, {
        document: selfRecurDoc,
        kit: ElementorKitSchema.parse({ kitId: 9 }),
        registry: createDefaultRegistry(),
        pathname: "/self-guard/",
        renderTemplate: () => createElement("span", null, "SHOULD_NOT_RECURSE"),
      }),
    );
    expect(html).toContain("--content-width: 1200px");
    expect(html).toContain("--flex-direction: row");
    expect(html).toContain('data-shape="triangle-asymmetrical"');
    expect(html).toContain("fill: #ffffff");
    expect(html).toContain("height: 60px");
    expect(html).not.toContain("SHOULD_NOT_RECURSE");

    // Mode B boxed container `.e-con-inner > .elementor-shape` scraping + form `selected_button_icon`
    const boxedShapeHtml = `<!doctype html><html><body>
      <div data-elementor-type="wp-page" data-elementor-id="108" class="elementor elementor-108">
        <div class="elementor-element elementor-element-bcon1 e-flex e-con-boxed e-con e-parent" data-id="bcon1" data-element_type="container">
          <div class="e-con-inner">
            <div class="elementor-shape elementor-shape-top" data-shape="triangle-asymmetrical" data-negative="true"></div>
            <div class="elementor-element elementor-element-frm1 elementor-widget elementor-widget-form" data-id="frm1" data-element_type="widget" data-widget_type="form.default">
              <div class="elementor-widget-container">
                <form class="elementor-form" name="Inquiry">
                  <div class="elementor-field-group"><input type="email" name="form_fields[email]" required /></div>
                  <div class="elementor-field-group elementor-field-type-submit">
                    <button type="submit"><svg class="e-font-icon-svg e-fas-comments"></svg><span>Send Now</span></button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        </div>
      </div>
    </body></html>`;
    const boxedDocs = extractDocumentsFromLiveDom({
      slug: "boxed-shape",
      html: boxedShapeHtml,
      cssByPostId: {
        108: ".elementor-108 .elementor-element.elementor-element-bcon1 > .e-con-inner > .elementor-shape-top .elementor-shape-fill { fill: #fafafa; }",
      },
      kitId: 9,
    });
    const boxedPage = boxedDocs.find((d) => d.documentId === "wp-page:108");
    expect(boxedPage).toBeDefined();
    const conEl = boxedPage?.elements[0];
    expect(conEl?.elType).toBe("container");
    if (conEl?.elType === "container") {
      expect(conEl.settings.shape_top?.type).toBe("triangle-asymmetrical");
      expect(conEl.settings.shape_top?.negative).toBe(true);
      expect(conEl.settings.shape_top?.color).toBe("#fafafa");
      const frmEl = conEl.elements[0];
      expect(frmEl?.elType).toBe("widget");
      if (frmEl?.elType === "widget") {
        expect(frmEl.settings.selected_button_icon).toEqual({
          value: "e-font-icon-svg e-fas-comments",
        });
      }
    }
  });
});
