# Page Signals — SEO Page Inspector

SEO check of the rendered page: title, description, canonical, robots, social previews, hreflang, images and links.

Version 0.5.0 · [Download page-signals.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/page-signals.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/page-signals.png" width="300" alt="Page Signals inspecting makewaves.be, light"> <img src="../../screenshots/page-signals-dark.png" width="300" alt="Page Signals inspecting makewaves.be, dark">

## How to use it

1. Click the icon on any page. The top card shows a 0–100 page score and one cell per signal, with the issues lit; every signal is listed below. Tap the score for the breakdown.
2. Switch between **All** and **Issues** to see only what needs work. The copy button next to a value copies it.
3. Press **Run technical pass** to also check the response status, redirects, `X-Robots-Tag`, internal link responses, mixed content, `robots.txt` and the sitemap.
4. The play button next to **External pass** checks outgoing links (up to 24 URLs on 10 sites).

The **?** at the top of the coloured card explains how it works, and **Show me around** walks you through the controls one by one.

The toolbar icon opens a popup. To keep it open beside the page, press the pin button at the top right of the coloured card: it moves into Chrome's side panel, which you close with its X. With the panel open, clicking the icon on another tab refreshes the panel for that tab.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- The default scan reads only the rendered page (the DOM), so it sees what JavaScript added after load. It makes no network requests.
- The score is a local rule of thumb, not a Google ranking score. Checks that do not apply (a page without images or `hreflang`) are left out instead of counted against the page. A rendered `noindex` caps the score below 50, a missing title below 70.
- The technical and external passes only run when you press them. Chrome asks for access to exactly the sites involved, and that access is released after the check.
- For these passes Page Signals requests the page and its links itself. A link whose address has parameters is only checked when the site answers a header-only request; otherwise it is listed as not checked, so a link that does something when opened is never triggered. The site access borrowed for a pass is given back afterwards, also when you close the popup halfway.
- Page data is never sent to a separate service.
- At most every six hours it reads its own version number from GitHub (`raw.githubusercontent.com`) and shows a note under the coloured card when a newer version is out. Nothing about you or your pages is sent.

## Permissions

- `activeTab`: access to the current tab, only after you click the icon
- `scripting`: run its reader script in that tab
- `sidePanel`: show its panel beside the page
- `storage`: remember settings and results in this browser
- Optional site access, asked per site when a check needs it: `http://*/*`, `https://*/*`
- No standing access to any website.
