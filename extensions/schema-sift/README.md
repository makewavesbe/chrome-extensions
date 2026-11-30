# Schema Sift — Structured Data Inspector

Extract and validate structured data (JSON-LD and Microdata) from the live page.

Version 0.4.0 · [Download schema-sift.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/schema-sift.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/schema-sift.png" width="300" alt="Schema Sift inspecting makewaves.be, light"> <img src="../../screenshots/schema-sift-dark.png" width="300" alt="Schema Sift inspecting makewaves.be, dark">

## How to use it

1. Click the icon on any page. Each item found (Product, Article, BreadcrumbList…) is a tab; a tab with a problem says how many errors it has.
2. The item is shown as a tree, the way the page declares it. A required property that is missing is drawn as an empty slot where it belongs; recommended ones are shown more quietly and fold away when there are many.
3. **Raw JSON** at the bottom shows the item as the page wrote it.
4. The copy button copies everything found as JSON. **Rich Results Test** opens the current page in Google's own tool for the final verdict. The round arrow reads the page again.

The toolbar icon opens a popup. To keep it open beside the page, press the pin button at the top right of the coloured card: it moves into Chrome's side panel, which you close with its X. With the panel open, clicking the icon on another tab refreshes the panel for that tab.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- It reads the rendered page, so it also catches JSON-LD that JavaScript injects after load, which tools that fetch the URL can miss. `@graph` blocks are flattened into separate entities.
- Each entity is checked against Google's documented required and recommended properties per type. The rules live in `rules.js` (Product, Offer, Review, Recipe, Article, BreadcrumbList, FAQPage, Event, JobPosting, Organization, LocalBusiness, VideoObject and related types). Other types get generic Schema.org checks only.
- It does not reproduce Google's rich-result eligibility decision, which is not public. That is what the Rich Results Test button is for.
- No network requests of its own.

## Permissions

- `activeTab`: access to the current tab, only after you click the icon
- `scripting`: run its reader script in that tab
- `sidePanel`: show its panel beside the page
- `storage`: remember settings and results in this browser
- No standing access to any website.
