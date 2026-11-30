# Swatchbird — Page Color Picker

Pick any colour on screen, check its contrast, and find the matching CSS variable.

Version 0.2.3 · [Download swatchbird.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/swatchbird.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/swatchbird.png" width="380" alt="Swatchbird inspecting makewaves.be">

## How to use it

1. Click the icon, then **Pick from screen** and click any pixel, inside or outside the page.
2. The panel shows the hex value, the contrast ratio against white and against black, and the CSS variable on the page that has this colour, if there is one.
3. Your seven most recent colours stay under **Recent colours**. Click one to bring it back.

Swatchbird opens in the side panel. To get a popup instead, right-click its toolbar icon and switch **Use side panel by default**.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- Swatchbird uses Chrome's built-in eyedropper, so it needs no screenshot of the page.
- Contrast is calculated locally with the WCAG formula. For the CSS match it reads the custom properties defined on the page's root element and compares their colours with yours.
- The palette history is stored in this browser only.

## Permissions

- `activeTab`: access to the current tab, only after you click the icon
- `contextMenus`: the right-click option **Use side panel by default**
- `scripting`: run its reader script in that tab
- `storage`: remember settings and results in this browser
- `sidePanel`: show its panel beside the page
- No standing access to any website.
