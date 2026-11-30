# Page Signals — SEO Page Inspector

SEO check of the rendered page: title, description, canonical, robots, social previews, hreflang, images and links.

Version 0.3.2 · [Download page-signals.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/page-signals.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/page-signals.png" width="380" alt="Page Signals inspecting makewaves.be">

## How to use it

1. Click the icon on any page. The side panel shows a 0–100 page score and every signal it found.
2. Switch between **All** and **Issues** to see only what needs work. The copy button next to a value copies it.
3. Press refresh on **Technical pass** to also check the response status, `X-Robots-Tag`, internal link responses, mixed content, `robots.txt` and the sitemap.
4. **External pass** checks outgoing links (up to 24 URLs on 10 sites).

Page Signals opens in the side panel. To get a popup instead, right-click its toolbar icon and switch **Use side panel by default**.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- The default scan reads only the rendered page (the DOM), so it sees what JavaScript added after load. It makes no network requests.
- The score is a local rule of thumb, not a Google ranking score. Checks that do not apply (a page without images or `hreflang`) are left out instead of counted against the page. A rendered `noindex` caps the score below 50, a missing title below 70.
- The technical and external passes only run when you press them. Chrome asks for access to exactly the sites involved, and that access is released after the check.
- Page data is never sent to a separate service.

## Permissions

- `activeTab`: access to the current tab, only after you click the icon
- `contextMenus`: the right-click option **Use side panel by default**
- `scripting`: run its reader script in that tab
- `sidePanel`: show its panel beside the page
- `storage`: remember settings and results in this browser
- Optional site access, asked per site when a check needs it: `http://*/*`, `https://*/*`
- No standing access to any website.
