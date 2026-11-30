# Page Spine — Heading Outline

See a page's H1–H6 outline, with hierarchy problems flagged.

Version 0.2.3 · [Download page-spine.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/page-spine.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/page-spine.png" width="380" alt="Page Spine inspecting makewaves.be">

## How to use it

1. Click the icon on any page. The side panel lists every heading, indented by level.
2. Switch to **Issues** to see missing or repeated H1s, skipped levels, empty headings and outlines that start too deep.
3. Click a row to scroll to that heading; it lights up briefly on the page.

Page Spine opens in the side panel. To get a popup instead, right-click its toolbar icon and switch **Use side panel by default**.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- Clicking the icon gives temporary access to that one tab. Page Spine reads the headings from the rendered page and analyses the outline locally.
- It makes no network requests and has no access to a page until you click it.

## Permissions

- `activeTab`: access to the current tab, only after you click the icon
- `contextMenus`: the right-click option **Use side panel by default**
- `scripting`: run its reader script in that tab
- `sidePanel`: show its panel beside the page
- `storage`: remember settings and results in this browser
- No standing access to any website.
