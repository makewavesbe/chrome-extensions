# Pacenote

Keep a history of PageSpeed Insights and WebPageTest runs, compare them, and export a PDF report.

Version 0.3.2 · [Download pacenote.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/pacenote.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/pacenote.png" width="380" alt="Pacenote inspecting makewaves.be">

## How to use it

1. Click the icon on the page you want to test and press **Run test**, or open a finished result on pagespeed.web.dev and open Pacenote there.
2. Give the run a label ("Baseline", "After image fixes") and a note, then **Save session**.
3. After your fixes, test again and save. Tick two sessions under **History** to compare them: score and metric changes, audits fixed, new issues, and what is still open.
4. **Create PDF report** (**Create PDF comparison** when two sessions are ticked) opens a printable A4 report; save it with Chrome's **Save as PDF**.
5. Optional: **Import WebPageTest JSON** (on the WebPageTest result page: Export → Download JSON) adds that tool's findings and a request waterfall to a run.
6. Running tests from the panel needs a free Google API key: gear icon → Settings. In Google Cloud, enable **PageSpeed Insights API** and **Chrome UX Report API**, then create an API key.

Pacenote opens in a popup. To get the side panel instead, right-click its toolbar icon and switch **Use side panel by default**.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- With a key set, Pacenote calls Google's PageSpeed Insights API for mobile and desktop itself, and adds real-visitor data from the Chrome UX Report. Without one, it reads the analysis you have open on pagespeed.web.dev straight from the Lighthouse data embedded in that page, so the numbers match PSI exactly.
- A problem that both PSI and WebPageTest flag is listed once and marked as confirmed by both. Comparisons only diff tools that ran on both sides.
- Runs are stored in this browser only (`chrome.storage.local`). After every change a backup is written to `Downloads/Pacenote backups/`; removing the extension deletes its storage, so import that file to get your runs back.
- It talks only to pagespeed.web.dev and Google's two APIs. Your API key stays in the browser.

## Permissions

- `activeTab`: access to the current tab, only after you click the icon
- `contextMenus`: the right-click option **Use side panel by default**
- `scripting`: run its reader script in that tab
- `sidePanel`: show its panel beside the page
- `storage`: remember settings and results in this browser
- `unlimitedStorage`: keep a long run history
- `downloads`: save files to your Downloads folder
- `downloads.ui`: keep automatic backups from opening the downloads bar
- Site access: `https://pagespeed.web.dev/*`, `https://www.googleapis.com/*`, `https://chromeuxreport.googleapis.com/*`
