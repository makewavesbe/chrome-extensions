# Extension Clinic — Extension Risk Audit

Audit the extensions you have installed, and find the one that breaks a page.

Version 0.2.1 · [Download extension-clinic.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/extension-clinic.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/extension-clinic.png" width="380" alt="Extension Clinic inspecting makewaves.be">

## How to use it

1. Click the icon. The panel lists every installed extension, grouped as **Needs a look**, **May interfere with sites**, **Expected broad access** and **Enabled, narrow access**.
2. The **This site** tag marks extensions that can read or change the site in your current tab.
3. When a page misbehaves, press **Start the isolation test** on that page, then tap extensions to switch them off. Each toggle reloads the page so you see at once whether the problem is gone.
4. Press **End test and restore** to switch everything back on.
5. The number on the toolbar icon is how many extensions need a look.

Extension Clinic opens in the side panel. To get a popup instead, right-click its toolbar icon and switch **Use side panel by default**.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- It reads Chrome's own extension inventory (`chrome.management`): names, versions, permission lists and site patterns. It never reads page content.
- Broad access alone is not a finding. A catalog in `risk.js` maps known extensions to a category (password manager, content blocker, and so on); when broad access is what that category exists to do, the extension lands in **Expected broad access**. Only unknown extensions with broad or high-impact permissions are flagged.
- The isolation test saves which extensions were enabled before it starts, so everything is restored afterwards, even if you close the panel halfway.
- The `tabs` permission is used only to read the address of the active tab for the site match.

## Permissions

- `management`: list installed extensions and switch them on or off
- `activeTab`: access to the current tab, only after you click the icon
- `tabs`: read the address and title of open tabs
- `contextMenus`: the right-click option **Use side panel by default**
- `sidePanel`: show its panel beside the page
- `storage`: remember settings and results in this browser
- No standing access to any website.
