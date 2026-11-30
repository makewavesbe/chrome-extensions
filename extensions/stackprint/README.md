# Stackprint — Private Technology Inspector

See which platform, frameworks, analytics, consent tool, CDN, fonts and marketing pixels a page uses.

Version 0.1.1 · [Download stackprint.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/stackprint.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/stackprint.png" width="380" alt="Stackprint inspecting makewaves.be">

## How to use it

1. Click the icon on any page. Results are grouped by category: platform, frameworks, analytics, consent, marketing, infrastructure, fonts.
2. Open a result to see the evidence behind it: the script URL, DOM marker, global variable, tag ID or cookie name that matched.
3. Use the filter box or the category tabs to narrow the list. The copy button copies the result.

Stackprint opens in a popup. To get the side panel instead, right-click its toolbar icon and switch **Use side panel by default**.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- Stackprint scans the open page locally and compares what it finds with a signature catalog that ships inside the extension (`signatures.js`). Each match carries a confidence level.
- It detects, among others: HubSpot, WordPress, WooCommerce, Shopify, Webflow, Squarespace, Drupal; React, Next.js, Vue, Nuxt, Angular, SvelteKit, jQuery; Google Tag Manager, GA4, Adobe Analytics, Matomo, Plausible, Clarity, Hotjar; OneTrust, Cookiebot, Didomi, CookieYes; Meta Pixel, LinkedIn Insight, TikTok, Pinterest, Google Ads, Microsoft UET, Klaviyo, Intercom; Cloudflare, CloudFront, Vercel; Google Fonts, Adobe Fonts, Font Awesome.
- Only cookie names are read, never cookie values or page content. There is no server, no account and no download of signatures.
- With the side panel open on another tab, it asks before borrowing access to that site and releases it right after the scan.

## Permissions

- `activeTab`: access to the current tab, only after you click the icon
- `contextMenus`: the right-click option **Use side panel by default**
- `scripting`: run its reader script in that tab
- `sidePanel`: show its panel beside the page
- `storage`: remember settings and results in this browser
- Optional site access, asked per site when a check needs it: `http://*/*`, `https://*/*`
- No standing access to any website.
