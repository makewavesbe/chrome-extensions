# Page Spine — Heading Outline

See a page's H1–H6 outline, with hierarchy problems flagged.

Version 0.4.0 · [Download page-spine.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/page-spine.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/page-spine.png" width="300" alt="Page Spine inspecting makewaves.be, light"> <img src="../../screenshots/page-spine-dark.png" width="300" alt="Page Spine inspecting makewaves.be, dark">

## How to use it

1. Click the icon on any page. Every heading is listed, indented by level; the bars in the top card show the outline's rhythm (taller is a higher level).
2. Switch to **Issues** to see missing or repeated H1s, skipped levels, empty headings and outlines that start too deep.
3. Click a row to scroll to that heading; it lights up briefly on the page.
4. The round arrow next to **All / Issues** rereads the page; it is rarely needed. It also rescans by itself when you switch tabs with the side panel open.

The **?** at the top of the coloured card explains how it works, and **Show me around** walks you through the controls one by one.

The toolbar icon opens a popup. To keep it open beside the page, press the pin button at the top right of the coloured card: it moves into Chrome's side panel, which you close with its X. With the panel open, clicking the icon on another tab refreshes the panel for that tab.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- Clicking the icon gives temporary access to that one tab. Page Spine reads the headings from the page's own document and analyses the outline locally. Headings inside frames and shadow DOM are not read.
- It makes no network requests about the page and has no access to a page until you click it.
- At most every six hours it reads its own version number from GitHub (`raw.githubusercontent.com`) and shows a note under the coloured card when a newer version is out. Nothing about you or your pages is sent.

## Permissions

- `activeTab`: access to the current tab, only after you click the icon
- `scripting`: run its reader script in that tab
- `sidePanel`: show its panel beside the page
- `storage`: remember settings and results in this browser
- No standing access to any website.
