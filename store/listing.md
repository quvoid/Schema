# Chrome Web Store listing

**Name:** Schema Studio: Schema Markup Generator & Validator

**Summary (132 chars max):**
Generate schema.org JSON-LD auto-filled from any page, validate it against the full vocabulary, and audit whole sites in bulk.

**Category:** Developer Tools

**Description:**
Schema Studio creates and checks structured data (schema.org JSON-LD) without copy-pasting between tools.

GENERATOR
• Open the side panel on any page. It detects the page type and fills every field from the page: existing markup, meta tags, headings, images, prices, FAQs, breadcrumbs, dates, authors, and data from headless/Next.js sites.
• 13 types: Article, Breadcrumb, Event, FAQ, How-to, Job Posting, Local Business, Organization, Person, Product/ProductGroup, Recipe, Video, Website.
• Live JSON-LD and validation as you edit. Copy, or send to Google's Rich Results Test.
• Compare: see what your new markup adds, changes or removes versus what's on the page now, with error counts for both.

VALIDATOR
• Checks JSON-LD and Microdata against the complete schema.org vocabulary: unknown types, properties not valid for a type, wrong nested types, invalid enumeration values, malformed dates and numbers, with "did you mean" suggestions.
• Adds Google rich-result required and recommended properties.
• Works on the live rendered page, so JavaScript-injected markup is checked too.

BULK AUDIT
• Enter a domain (reads robots.txt and sitemaps, including indexes and .gz) or upload a CSV or Excel file / paste URLs / use a Google Sheet.
• Detects each page's type, reports which pages have, lack or partly have schema, and generates JSON-LD for the gaps. Export Excel, ZIP, JSON or CSV.
• Needs review: flags duplicate schema, values that aren't visible on the page, and pages whose type is unclear.
• Beginner friendly: a Start here guide explains schema, the tools and where to paste the code.
• Finds schema added by JavaScript: pages that show none in their HTML are opened in a background tab to make sure.
• Polite by default: respects robots.txt and Crawl-delay, with adjustable parallelism and delay.

PRIVACY
Everything runs locally. No account, no server, no tracking.

**Single purpose (for review):** Generate, validate and audit schema.org structured data for web pages.

**Permission justifications:**
- host permissions (<all_urls>): read the current page and fetch the pages/sitemaps the user chooses to analyse.
- scripting: read the rendered HTML of the current tab.
- tabs: know the current tab's URL.
- sidePanel: show the tool beside the page.
- storage: save scan settings.
- contextMenus: right-click shortcuts.

**Data usage disclosures:** Does not collect or transmit user data.

**Privacy policy URL:** host extension/privacy.html (e.g. GitHub Pages) and paste its URL.

**Screenshots to capture (1280×800):** Generator on a product page; Validator results; Compare tab; Bulk audit results.
