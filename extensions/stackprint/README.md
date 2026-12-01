# Stackprint — Private Technology Inspector

See which platform, frameworks, analytics, consent tool, CDN, fonts and marketing pixels a page uses.

Version 0.3.0 · [Download stackprint.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/stackprint.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/stackprint.png" width="300" alt="Stackprint inspecting makewaves.be, light"> <img src="../../screenshots/stackprint-dark.png" width="300" alt="Stackprint inspecting makewaves.be, dark">

## How to use it

1. Click the icon on any page. One sheet lists every category (platform, frameworks, analytics, consent, marketing, infrastructure, fonts) with what was found in it, or "none found".
2. Click a name to see the evidence under it: the script address, page marker, global variable, tag ID or cookie name that matched. "Likely" or "possible" is shown only when the match is not strong.
3. The filter field narrows the names. **Copy report** copies the result, and **Rescan** rereads the page.

The **?** at the top of the coloured card explains how it works, and **Show me around** walks you through the controls one by one.

The toolbar icon opens a popup. To keep it open beside the page, press the pin button at the top right of the coloured card: it moves into Chrome's side panel, which you close with its X. With the panel open, clicking the icon on another tab refreshes the panel for that tab.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- Stackprint scans the open page locally and compares what it finds with a signature catalog that ships inside the extension (`signatures.js`). Each match carries a confidence level.
- It detects, among others: HubSpot, WordPress, WooCommerce, Shopify, Webflow, Squarespace, Drupal; React, Next.js, Vue, Nuxt, Angular, SvelteKit, jQuery; Google Tag Manager, GA4, Adobe Analytics, Matomo, Plausible, Clarity, Hotjar; OneTrust, Cookiebot, Didomi, CookieYes; Meta Pixel, LinkedIn Insight, TikTok, Pinterest, Google Ads, Microsoft UET, Klaviyo, Intercom; Cloudflare, CloudFront, Vercel; Google Fonts, Adobe Fonts, Font Awesome.
- Only cookie names are read, never cookie values or page content. There is no server, no account and no download of signatures.
- With the side panel open on another tab, it asks before borrowing access to that site and releases it right after the scan.
- At most every six hours it reads its own version number from GitHub (`raw.githubusercontent.com`) and shows a note under the coloured card when a newer version is out. Nothing about you or your pages is sent.

## Permissions

- `activeTab`: access to the current tab, only after you click the icon
- `scripting`: run its reader script in that tab
- `sidePanel`: show its panel beside the page
- `storage`: remember settings and results in this browser
- Optional site access, asked per site when a check needs it: `http://*/*`, `https://*/*`
- No standing access to any website.
