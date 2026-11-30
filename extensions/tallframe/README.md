# Tallframe

Take a full-page screenshot that never leaves your computer.

Version 0.2.3 · [Download tallframe.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/tallframe.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/tallframe.png" width="380" alt="Tallframe inspecting makewaves.be">

## How to use it

1. Click the icon on the page you want to capture. The popup shows the page size and how many frames it needs.
2. Press **Capture full page** and leave the tab alone while it scrolls.
3. Check the preview and save the PNG through Chrome's download window.

Tallframe opens in a popup. To get the side panel instead, right-click its toolbar icon and switch **Use side panel by default**.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- Tallframe scrolls the page one screen at a time, takes a picture of each screen, and stitches the pictures into one PNG inside the extension.
- Sticky headers and other fixed elements are kept in the first frame and hidden in the rest, so they do not repeat down the image. Your scroll position is put back when the capture ends or fails.
- Very large pages are refused before the image gets too big for the browser; zoom out or capture in sections instead.
- Nothing is uploaded.

## Permissions

- `activeTab`: access to the current tab, only after you click the icon
- `contextMenus`: the right-click option **Use side panel by default**
- `downloads`: save files to your Downloads folder
- `scripting`: run its reader script in that tab
- `sidePanel`: show its panel beside the page
- `storage`: remember settings and results in this browser
- No standing access to any website.
