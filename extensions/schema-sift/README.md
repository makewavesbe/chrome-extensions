# Schema Sift — Structured Data Inspector

Extract and validate structured data (JSON-LD and Microdata) from the live page.

Version 0.3.3 · [Download schema-sift.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/schema-sift.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/schema-sift.png" width="380" alt="Schema Sift inspecting makewaves.be">

## How to use it

1. Click the icon on any page. Each entity found (Product, Article, BreadcrumbList…) gets a row with a **Complete**, **Optional**, **Warnings** or **Errors** label.
2. Open a row to see which properties are missing, the exact property path, and the full JSON.
3. **Copy JSON** copies everything found. **Rich Results Test** opens the page in Google's own tool for the final verdict.

Schema Sift opens in the side panel. To get a popup instead, right-click its toolbar icon and switch **Use side panel by default**.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- It reads the rendered page, so it also catches JSON-LD that JavaScript injects after load, which tools that fetch the URL can miss. `@graph` blocks are flattened into separate entities.
- Each entity is checked against Google's documented required and recommended properties per type. The rules live in `rules.js` (Product, Offer, Review, Recipe, Article, BreadcrumbList, FAQPage, Event, JobPosting, Organization, LocalBusiness, VideoObject and related types). Other types get generic Schema.org checks only.
- It does not reproduce Google's rich-result eligibility decision, which is not public. That is what the Rich Results Test button is for.
- No network requests of its own.

## Permissions

- `activeTab`: access to the current tab, only after you click the icon
- `contextMenus`: the right-click option **Use side panel by default**
- `scripting`: run its reader script in that tab
- `sidePanel`: show its panel beside the page
- `storage`: remember settings and results in this browser
- No standing access to any website.
