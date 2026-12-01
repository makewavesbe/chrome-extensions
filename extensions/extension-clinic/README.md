# Extension Clinic — Extension Risk Audit

Audit the extensions you have installed, and find the one that breaks a page.

Version 0.4.0 · [Download extension-clinic.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/extension-clinic.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/extension-clinic.png" width="300" alt="Extension Clinic inspecting makewaves.be, light"> <img src="../../screenshots/extension-clinic-dark.png" width="300" alt="Extension Clinic inspecting makewaves.be, dark">

## How to use it

1. Click the icon. The **Audit** tab lists only the extensions that need a look, grouped under the reason, with what each can reach. **N others look fine** opens the rest.
2. The word "here" on a row means that extension can read or change the site in your current tab.
3. When a page misbehaves, open **Find the culprit** on that page and press **Start**. The test belongs to that tab and names it. Extension Clinic switches half of your extensions off, reloads the page and asks **Is the page still broken?** Answer **Still broken** or **Works now**; each answer halves the suspects, so 20 extensions take about five steps.
4. After each step it checks what Chrome really switched; if an extension would not switch, it stops and offers **Try again** instead of asking. At the end it names the likely extension, with everything else back on and only that one off, and offers **Keep it off** or **Switch everything back on**. If no single extension is the cause, it says so and restores everything.
5. **Stop and switch everything back on** ends a test at any moment. If an extension cannot be switched back on, **End the test anyway** closes the test and lists what is still off. During a test the switches are locked, so the result stays reliable. While a test runs, the toolbar icon shows **TEST**, also after you close the popup or restart Chrome.
6. Outside a test, a switch asks **Disable?** first, so a stray click cannot turn an extension off.
7. The number on the toolbar icon is how many extensions need a look.

The **?** at the top of the coloured card explains how it works, and **Show me around** walks you through the controls one by one.

The toolbar icon opens a popup. To keep it open beside the page, press the pin button at the top right of the coloured card: it moves into Chrome's side panel, which you close with its X. With the panel open, clicking the icon on another tab refreshes the panel for that tab.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- It reads Chrome's own extension inventory (`chrome.management`): names, versions, permission lists and site patterns. It never reads page content.
- Broad access alone is not a finding. A catalog in `risk.js` maps known extensions to a category (password manager, content blocker, and so on); when broad access is what that category exists to do, the extension lands in **Expected broad access**. Only unknown extensions with broad or high-impact permissions are flagged. The catalog only counts for extensions installed from the Chrome Web Store: one you loaded yourself (unpacked) with broad access is always listed under **Needs a look**, so check it is yours.
- The culprit test saves which extensions were enabled before it starts, so everything can be restored afterwards, also when you close the popup halfway. Each step it switches off half of the remaining suspects; your answer tells it which half holds the culprit.
- The `tabs` permission is used only to read the address of the active tab for the site match.
- At most every six hours it reads its own version number from GitHub (`raw.githubusercontent.com`) and shows a note under the coloured card when a newer version is out. Nothing about you or your pages is sent.

## Permissions

- `management`: list installed extensions and switch them on or off
- `activeTab`: access to the current tab, only after you click the icon
- `tabs`: read the address and title of open tabs
- `sidePanel`: show its panel beside the page
- `storage`: remember settings and results in this browser
- No standing access to any website.
