# Schema Studio

## Chrome extension (recommended)

Everything runs in the browser. No server, no account, no tracking.

**Side panel** (click the toolbar icon), for the page you're on:
- **Generator:** detects the page type and fills every field from the live page (existing markup, meta tags, headings, images, prices, FAQs, breadcrumbs, dates, authors, plus Next.js/headless CMS data). It covers 13 types, mirroring TechnicalSEO's generator: Article, Breadcrumb, Event, FAQ, How-to, Job Posting, Local Business, Organization, Person, Product/ProductGroup, Recipe, Video, Website. The output has JSON-LD, Validation and Compare tabs, where Compare shows the page's current markup next to the new one.
- **Validator:** checks JSON-LD and Microdata against the full schema.org vocabulary, plus Google rich-result rules.

**Full app** ("Bulk audit ↗" in the panel, or right-click the toolbar icon):
- **Start here:** a beginner guide that opens on first install: what schema is, which tool to use, key terms, where the code goes.
- **Bulk audit:** a 4-step flow. Give it a domain (it reads robots.txt and sitemaps, including indexes and .gz files) or a CSV, Excel (.xlsx), Google Sheet or pasted URLs. It classifies each page, scores schema health, finds missing or partial schema, generates JSON-LD in bulk, and exports Excel, ZIP (one file per page + index), JSON or CSV.
- **Needs review:** pages flagged for a human look: a page type it's unsure about, duplicate schema blocks (two Organization nodes), schema values not visible on the page (names, prices, ratings, both in existing and generated markup), canonical pointing elsewhere.
- **Settings:** parallel requests, delay between requests, max URLs, whether to respect robots.txt (on by default, and it honours Crawl-delay), and whether to check JavaScript pages in a browser tab.

**Schema added by JavaScript** (Angular, Next.js, tag managers): when a page's HTML shows no schema, it is opened in a real browser and the finished page is read. The extension uses a muted tab in a minimized window; the web app uses the installed Chrome, headless (`CHROME_PATH` to override, `RENDER_CONCURRENCY` default 3; off when `HOST` isn't local unless `RENDER_JS=1`). When a page has only part of its schema, three pages of each template are opened, and the rest too if any of them gains something. `test/fixtures-js.js` is a small site of JavaScript traps used by the tests. See `lib/jsSchema.js`.

**Finding pages:** every sitemap in robots.txt is read, plus the usual addresses when those list few pages, nested indexes and sitemaps listed among ordinary pages. If fewer than 50 pages are listed, links are followed too. Unreadable sitemaps are reported, never skipped silently.

**Validator in bulk:** generated code is validated automatically; the result is shown per page and included in every download.

**Wayback Machine:** a button in Bulk audit looks up when archive.org first saved each blog post, and flags posts that are older than their stated publish date. It never changes a date by itself.

### Install (developer mode)
```bash
npm run build:ext        # builds ./extension from the shared sources
```
Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and select `extension/`. After rebuilding, click the reload icon on the extension's card.

### Publish to the Chrome Web Store
```bash
npm run package:ext      # → dist/schema-studio-<version>.zip
```
Upload the zip in the Chrome Web Store developer dashboard. The listing text, permission justifications and data disclosures are in `store/listing.md`. Host `extension/privacy.html` somewhere public and use its URL as the privacy policy. Bump `version` in `extension/manifest.json` for each release.

### Develop
- Shared logic is in `lib/`; the UI is a React app in `ui/` (Vite + Tailwind, components on Radix, Motion, cmdk, Sonner, react-dropzone). Edit those, not the copies in `extension/`. `npm run build:ext` builds the UI and writes `extension/app.html` and `extension/panel.html`.
- `npm run dev:ui` runs the UI with hot reload (start `npm run dev` alongside it for the API).
- Extension-only files: `extension/backend.js` (local implementation of the API routes), `app-entry.js` / `panel.js` (install the backend, then load the UI bundle), `settings.js`, `background.js`, `manifest.json`.
- `lib/http.browser.js` replaces the Node fetch layer inside the extension.
- `npm test` runs the test suite: validator, Microdata, dates, robots.txt, embedded app data, authors and images.

## Web app / bulk audit

Audit and generate schema.org structured data for a whole site.

1. **Input:** a domain, a CSV/TXT upload, a public Google Sheet link, or pasted URLs.
2. **Discover:** for a domain, it reads robots.txt `Sitemap:` lines, then `/sitemap.xml`, `/sitemap_index.xml`, `/wp-sitemap.xml` and others. It follows sitemap indexes and `.xml.gz` files. Without a sitemap it falls back to a shallow internal-link crawl. Large sites are sampled round-robin across child sitemaps, so posts, pages, products and other sections are all represented.
3. **Scan:** each page is checked for existing JSON-LD, Microdata and RDFa, and the markup is validated: broken JSON, missing required or recommended properties.
4. **Detect the page type** (homepage, blog post, listing, product, category, service, FAQ, profile, event, job, location, recipe, video, course, pricing, case study, legal, general). Detection uses URL structure, CMS body classes (WordPress/Shopify), Open Graph, existing schema and on-page signals such as price + cart, Q&A blocks or embedded video. Each decision shows a confidence level and the reasons behind it, and you can change any page's type.
5. **Report:** counts of URLs with schema, without schema, partial and complete. You also get *Schema needed*, a count of URLs per schema type (need / have / missing), and *Page types*, with each type's URL count and the schema it should have.
6. **Generate:** a connected JSON-LD `@graph` (Organization, WebSite, typed WebPage, BreadcrumbList, plus the main entity) for one URL or in bulk. Bulk results are full, indented JSON: on screen per page, and as Excel, ZIP (one .json per page), JSON or CSV. An **Author & organization** panel adds the same author, organization, URLs and logo to every page. Values that can't be read from the page are emitted as `"TODO: …"` and listed, never invented.

## Run

```bash
npm start            # http://127.0.0.1:4317 (next free port if taken)
PORT=8080 HOST=0.0.0.0 npm start
```

Requires Node 20 or later. Run `npm install` once; `npm start` builds the UI, then serves it.

| Env var | Default | Purpose |
|---|---|---|
| `PORT` / `HOST` | `4317` / `127.0.0.1` | Listen address |
| `CONCURRENCY` | `6` | Parallel page fetches per scan |
| `MAX_URLS` | `5000` | Hard cap per scan |
| `ALLOW_PRIVATE` | unset | Set `1` to allow scanning localhost/private IPs (blocked by default to prevent SSRF) |

## Where things live

- `lib/sitemap.js`: domain resolution, robots/sitemap discovery, crawl fallback, CSV/Sheet URL parsing
- `lib/extract.js`: page signal extraction and existing-schema parsing/validation
- `lib/classify.js`: page-type scoring
- `lib/schemaTypes.js`: **the playbook** (page type → required/recommended schema and why), type families, validation rules
- `lib/generate.js`: JSON-LD builders
- `lib/jobs.js`: scan jobs, summary, CSV export (jobs are in memory and expire after 6h)
- `ui/`: React UI (`src/views/` per screen, `src/components/ui.jsx` component kit)

## API

```
POST /api/jobs                {mode:"domain", domain, maxUrls} | {mode:"urls", urls} | {mode:"sheet", sheetUrl}
GET  /api/jobs/:id?since=N    progress + results from index N + summary
POST /api/jobs/:id/type       {url, pageType}     override a detected type
POST /api/jobs/:id/generate   {urls?:[...]}       JSON-LD per URL (all if omitted)
GET  /api/jobs/:id/export     audit CSV
POST /api/jobs/:id/cancel
GET  /api/meta                page-type playbook + schema notes
```
