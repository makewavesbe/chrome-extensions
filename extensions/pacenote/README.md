# Pacenote

Keep a history of PageSpeed Insights and WebPageTest runs, compare them, and export a PDF report.

Version 0.5.0 · [Download pacenote.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/pacenote.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/pacenote.png" width="300" alt="Pacenote inspecting makewaves.be, light"> <img src="../../screenshots/pacenote-dark.png" width="300" alt="Pacenote inspecting makewaves.be, dark">

## How to use it

1. Click the icon on the page you want to test and press **Run test**, or open a finished result on pagespeed.web.dev and open Pacenote there.
2. Give the result a label ("Baseline", "After image fixes") and a note, then **Save session**.
3. After your fixes, test again and save. Pacenote shows the two score rings side by side, the gain in the top card, and each metric as before → after with the change in green or red.
4. Under it, **Runs of this page** lists every saved run. Tick any two to compare them. Runs of other pages are not in this list.
5. **Details** on the summary line opens all scores, what was fixed, what is new and what is still open.
6. **Create PDF** makes a printable A4 report of the comparison; save it with Chrome's **Save as PDF**. The **···** on a run opens it in PageSpeed Insights, makes a PDF of that run alone, or deletes it.
7. Everything else is on the same screen, under the runs: **Saved pages** (every other page you tested), **Google API key**, and **Backup & import** (export or import your whole history, add a WebPageTest JSON, open PageSpeed Insights).
8. Running tests from Pacenote needs a free Google API key, pasted under **Google API key** on the main screen (it sits right under the test form until a key is saved). Without one, or when Google refuses the test, a red line says why and offers **Open Settings**. In Google Cloud, enable **PageSpeed Insights API** and **Chrome UX Report API**, then create an API key.

The **?** at the top of the coloured card explains how it works, and **Show me around** walks you through the controls one by one.

The toolbar icon opens a popup. To keep it open beside the page, press the pin button at the top right of the coloured card: it moves into Chrome's side panel, which you close with its X. With the panel open, clicking the icon on another tab refreshes the panel for that tab.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- With a key set, Pacenote calls Google's PageSpeed Insights API for mobile and desktop itself, and adds real-visitor data from the Chrome UX Report. Without one, it reads the analysis you have open on pagespeed.web.dev straight from the Lighthouse data embedded in that page, so the numbers match PSI exactly.
- A problem that both PSI and WebPageTest flag is listed once and marked as confirmed by both. Comparisons only diff tools that ran on both sides. An audit that a newer Lighthouse version no longer reports is listed as "no longer reported", not as fixed.
- Runs are stored in this browser only (`chrome.storage.local`). After every change a backup is written to `Downloads/Pacenote backups/` (a very large history is backed up without its screenshots, and a failed backup is shown in red); removing the extension deletes its storage, so import that file to get your runs back.
- It talks only to pagespeed.web.dev and Google's two APIs. Your API key stays in the browser.
- At most every six hours it reads its own version number from GitHub (`raw.githubusercontent.com`) and shows a note under the coloured card when a newer version is out. Nothing about you or your pages is sent.

## Permissions

- `activeTab`: access to the current tab, only after you click the icon
- `scripting`: run its reader script in that tab
- `sidePanel`: show its panel beside the page
- `storage`: remember settings and results in this browser
- `unlimitedStorage`: keep a long run history
- `downloads`: save files to your Downloads folder
- `downloads.ui`: keep automatic backups from opening the downloads bar
- Site access: `https://pagespeed.web.dev/*`, `https://www.googleapis.com/*`, `https://chromeuxreport.googleapis.com/*`
