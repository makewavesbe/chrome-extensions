# SiteRinse — Selective Site Reset

Clear cookies, storage, caches and service workers for the current site only.

Version 0.4.0 · [Download site-rinse.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/site-rinse.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/site-rinse.png" width="300" alt="SiteRinse inspecting makewaves.be, light"> <img src="../../screenshots/site-rinse-dark.png" width="300" alt="SiteRinse inspecting makewaves.be, dark">

## How to use it

1. Click the icon on the site you want to reset. The table lists what that site has stored, with the amount per kind.
2. Tick what to remove. Databases and cache storage start unticked, because web apps keep unsynced drafts there. A kind the site does not have is greyed out.
3. The sentence under the table says what will happen: that you will be signed out when Cookies is ticked, that a site keeping its login in storage will sign you out when storage or databases are ticked, or that you stay signed in. Your ticks are remembered for next time.
4. Press **Clear N kinds**. The button turns red and names the site; press it again to confirm. Changing a tick box, the tab or the site cancels the confirmation.
5. Chrome clears cookies for the whole domain, including its subdomains.

The **?** at the top of the coloured card explains how it works, and **Show me around** walks you through the controls one by one.

The toolbar icon opens a popup. To keep it open beside the page, press the pin button at the top right of the coloured card: it moves into Chrome's side panel, which you close with its X. With the panel open, clicking the icon on another tab refreshes the panel for that tab.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- SiteRinse uses Chrome's `browsingData` API limited to the origin of the current tab, plus a short script in that tab to count what is stored.
- It never touches history, downloads, passwords, autofill or any other site.
- At most every six hours it reads its own version number from GitHub (`raw.githubusercontent.com`) and shows a note under the coloured card when a newer version is out. Nothing about you or your pages is sent.

## Permissions

- `activeTab`: access to the current tab, only after you click the icon
- `browsingData`: clear stored site data
- `scripting`: run its reader script in that tab
- `sidePanel`: show its panel beside the page
- `storage`: remember settings and results in this browser
- No standing access to any website.
