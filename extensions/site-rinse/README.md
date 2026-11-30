# SiteRinse — Selective Site Reset

Clear cookies, storage, caches and service workers for the current site only.

Version 0.3.0 · [Download site-rinse.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/site-rinse.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/site-rinse.png" width="300" alt="SiteRinse inspecting makewaves.be, light"> <img src="../../screenshots/site-rinse-dark.png" width="300" alt="SiteRinse inspecting makewaves.be, dark">

## How to use it

1. Click the icon on the site you want to reset. The popup shows what that site has stored.
2. Tick what to remove: local and session storage, IndexedDB and Cache Storage, the HTTP cache, cookies, service workers. IndexedDB and Cache Storage start unticked, because web apps keep unsynced drafts there.
3. Press **Clear selected data**. The button turns red and names the site and how many kinds it will clear; press it again to confirm. Changing a tick box, the tab or the site cancels the confirmation.
4. Cookies are unticked by default because clearing them signs you out. Chrome clears cookies for the whole domain, including its subdomains.

The toolbar icon opens a popup. To keep it open beside the page, press the pin button at the top right of the coloured card: it moves into Chrome's side panel, which you close with its X. With the panel open, clicking the icon on another tab refreshes the panel for that tab.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- SiteRinse uses Chrome's `browsingData` API limited to the origin of the current tab, plus a short script in that tab to count what is stored.
- It never touches history, downloads, passwords, autofill or any other site.

## Permissions

- `activeTab`: access to the current tab, only after you click the icon
- `browsingData`: clear stored site data
- `scripting`: run its reader script in that tab
- `sidePanel`: show its panel beside the page
- `storage`: remember settings and results in this browser
- No standing access to any website.
