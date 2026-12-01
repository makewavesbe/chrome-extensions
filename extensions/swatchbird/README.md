# Swatchbird — Page Color Picker

Pick any colour on screen, check its contrast, and find the matching CSS variable.

Version 0.4.0 · [Download swatchbird.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/swatchbird.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/swatchbird.png" width="300" alt="Swatchbird inspecting makewaves.be, light"> <img src="../../screenshots/swatchbird-dark.png" width="300" alt="Swatchbird inspecting makewaves.be, dark">

## How to use it

1. Click the icon, then **Pick from screen** and click any pixel, inside or outside the page.
2. The top card takes the colour you picked and shows its hex value, which you can also type. Your seven most recent colours sit under it as swatches; click one to bring it back, **Clear** empties them.
3. The table shows the colour as text on white and on black, with the contrast ratio and what it is good for: all text, large text only, or not for text.
4. **On this page** lists the root-level CSS variables that have this colour. **Copy** next to one copies it as `var(--name)`. **Copy** in the bar copies the hex.

The **?** at the top of the coloured card explains how it works, and **Show me around** walks you through the controls one by one.

The toolbar icon opens a popup. To keep it open beside the page, press the pin button at the top right of the coloured card: it moves into Chrome's side panel, which you close with its X. With the panel open, clicking the icon on another tab refreshes the panel for that tab.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- Swatchbird uses Chrome's built-in eyedropper, so it needs no screenshot of the page.
- Contrast is calculated locally with the WCAG formula. For the CSS match it reads the custom properties defined on the page's root element and compares their colours with yours. Colours in any CSS notation are resolved by the browser first, and semi-transparent values are skipped.
- The palette history is stored in this browser only.
- At most every six hours it reads its own version number from GitHub (`raw.githubusercontent.com`) and shows a note under the coloured card when a newer version is out. Nothing about you or your pages is sent.

## Permissions

- `activeTab`: access to the current tab, only after you click the icon
- `scripting`: run its reader script in that tab
- `storage`: remember settings and results in this browser
- `sidePanel`: show its panel beside the page
- No standing access to any website.
