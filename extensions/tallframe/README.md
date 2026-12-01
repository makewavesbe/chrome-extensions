# Tallframe

Take a full-page screenshot that never leaves your computer.

Version 0.4.0 · [Download tallframe.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/tallframe.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/tallframe.png" width="300" alt="Tallframe inspecting makewaves.be, light"> <img src="../../screenshots/tallframe-dark.png" width="300" alt="Tallframe inspecting makewaves.be, dark">

## How to use it

1. Click the icon on the page you want to capture. The top card shows the page height and how many frames it needs.
2. Press **Capture full page** and leave the tab alone. Tallframe first scrolls the page once to load everything, then captures it frame by frame; the miniature fills as it goes. **Stop** ends it and puts the page back.
3. The miniature then shows the whole page. Click it to open the image full size, or press **Download PNG**, which saves it the way your Chrome is set to save downloads. **Again** captures again.
4. In the popup, keep it open until the capture finishes, or pin it first: clicking the page closes a popup and cancels the capture.
5. For a file opened from your computer, switch on **Allow access to file URLs** for Tallframe at `chrome://extensions`.

The **?** at the top of the coloured card explains how it works, and **Show me around** walks you through the controls one by one.

The toolbar icon opens a popup. To keep it open beside the page, press the pin button at the top right of the coloured card: it moves into Chrome's side panel, which you close with its X. With the panel open, clicking the icon on another tab refreshes the panel for that tab.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- Tallframe first scrolls the page from top to bottom once, so lazy images load and scroll animations have fired. Then it scrolls one screen at a time, takes a picture of each screen, and stitches the pictures into one PNG inside the extension. Animations are ended instantly while it captures and put back afterwards; a carousel that rotates on a timer can still be caught mid-slide.
- Sticky headers and other fixed elements are kept in the first frame and hidden in the rest, so they do not repeat down the image. Your scroll position and the hidden elements are put back when the capture ends, fails, or Tallframe is closed halfway. Pages that scroll inside a box instead of the window cannot be captured, and Tallframe says so.
- Very large pages are refused before the image gets too big for the browser; zoom out or capture in sections instead.
- Nothing is uploaded.
- At most every six hours it reads its own version number from GitHub (`raw.githubusercontent.com`) and shows a note under the coloured card when a newer version is out. Nothing about you or your pages is sent.

## Permissions

- `activeTab`: access to the current tab, only after you click the icon
- `downloads`: save files to your Downloads folder
- `scripting`: run its reader script in that tab
- `sidePanel`: show its panel beside the page
- `storage`: remember settings and results in this browser
- No standing access to any website.
