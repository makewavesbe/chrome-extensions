# TabTuck — Tab Memory Saver

Put idle tabs to sleep to save memory, with a visible wake page so nothing reloads by accident.

Version 0.5.0 · [Download tabtuck.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/tabtuck.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/tabtuck.png" width="380" alt="TabTuck inspecting makewaves.be">

<img src="../../screenshots/tabtuck-wake-page.png" width="700" alt="A sleeping tab: the page is unloaded until you press Wake this tab.">

A sleeping tab: the page is unloaded until you press Wake this tab.

## How to use it

1. **Sleep this tab** parks the current page. **Sleep other tabs** parks the background tabs in this window. Shortcuts: `Alt+Shift+S` and `Alt+Shift+O`.
2. A sleeping tab keeps its title and its icon, with a small moon on it. Open it and press **Wake this tab** to load the page again.
3. **Automatic** parks tabs you have not used for a set time (10 minutes to 4 hours).
4. **Keep this site awake** and the never-sleep list under **Safeguards** protect sites you always want live.
5. **Move to Shelf** takes sleeping tabs out of the tab bar and keeps them in a searchable list, to reopen with one click.
6. **Wake all** restores every sleeping tab.

TabTuck opens in a popup. To get the side panel instead, right-click its toolbar icon and switch **Use side panel by default**.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- Sleep has two stages. First the page is replaced by a tiny extension page, which stops its scripts, video and trackers. Then, once that page is in the background, TabTuck asks Chrome to discard it (**Deep sleep**), which frees its memory while the tab stays in the tab bar.
- Idle time counts from the moment you last left a tab. The active tab never sleeps. Pinned tabs, tabs playing audio, videos you started with sound, and pages with unsaved form input are protected by default. For the form check only a yes/no flag leaves the page, never what you typed.
- The original address is stored in the extension and also inside the sleep page itself, so a tab is not lost if one of the two disappears.
- Chrome does not tell extensions how much memory a tab uses, so TabTuck shows how many tabs are parked and in deep sleep, not a made-up number of megabytes saved.
- That is why it asks for access to all sites: it has to check forms and video on every tab before parking it. No analytics, no account, no network calls.

## Permissions

- `tabs`: read the address and title of open tabs
- `storage`: remember settings and results in this browser
- `alarms`: check on a timer which tabs are idle
- `contextMenus`: the right-click option **Use side panel by default**
- `sidePanel`: show its panel beside the page
- `favicon`: read a site's icon from Chrome's own cache
- Site access: `http://*/*`, `https://*/*`
