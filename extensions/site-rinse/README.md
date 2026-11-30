# SiteRinse — Selective Site Reset

Clear cookies, storage, caches and service workers for the current site only.

Version 0.2.3 · [Download site-rinse.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/site-rinse.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/site-rinse.png" width="380" alt="SiteRinse inspecting makewaves.be">

## How to use it

1. Click the icon on the site you want to reset. The popup shows what that site has stored.
2. Tick what to remove: local and session storage, IndexedDB and Cache Storage, the HTTP cache, cookies, service workers.
3. Press **Clear selected data** and confirm. The result stays visible until you close it.
4. Cookies are unticked by default because clearing them signs you out. Chrome clears cookies for the whole domain, including its subdomains.

SiteRinse opens in a popup. To get the side panel instead, right-click its toolbar icon and switch **Use side panel by default**.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- SiteRinse uses Chrome's `browsingData` API limited to the origin of the current tab, plus a short script in that tab to count what is stored.
- It never touches history, downloads, passwords, autofill or any other site.

## Permissions

- `activeTab`: access to the current tab, only after you click the icon
- `browsingData`: clear stored site data
- `contextMenus`: the right-click option **Use side panel by default**
- `scripting`: run its reader script in that tab
- `sidePanel`: show its panel beside the page
- `storage`: remember settings and results in this browser
- No standing access to any website.
