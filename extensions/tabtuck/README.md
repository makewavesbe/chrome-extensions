# TabTuck — Tab Memory Saver

Put idle tabs to sleep to save memory, with a visible wake page so nothing reloads by accident.

Version 0.7.0 · [Download tabtuck.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/tabtuck.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/tabtuck.png" width="300" alt="TabTuck inspecting makewaves.be, light"> <img src="../../screenshots/tabtuck-dark.png" width="300" alt="TabTuck inspecting makewaves.be, dark">

<img src="../../screenshots/tabtuck-sleeping-tabs.png" width="700" alt="Sleeping tabs in the tab bar: each site icon sits in a blue ring with a moon">

Sleeping tabs keep their title; the icon shows they are asleep.

<img src="../../screenshots/tabtuck-wake-page.png" width="700" alt="A sleeping tab: the page is unloaded until you press Wake this tab.">

A sleeping tab: the page is unloaded until you press Wake this tab.

## How to use it

1. Click the icon. **This window** lists your tabs: press **Sleep** on one, or **Sleep other tabs** for all background tabs. Shortcuts: `Alt+Shift+S` for the current tab and `Alt+Shift+O` for the others.
2. A tab that is kept awake says why: unsaved text, playing audio, pinned, a never-sleep site. A tab marked "not checked" was open before TabTuck was installed or updated: press **Reload** on its row, or choose **Sleep anyway** under its **···**. When a shortcut cannot put a tab to sleep, the toolbar icon shows "!" for a moment and its tooltip says why.
3. A sleeping tab keeps its title, and its icon sits in a blue ring with a small moon. Open it and press **Wake this tab**, or press **Wake** in the list. **Wake all** wakes every sleeping tab.
4. **Shelf** holds tabs you put away entirely: the buttons under its heading move the sleeping tabs to the shelf, open them all, or export the list, and the **···** on a shelf row removes that one. Shelf items live only in this extension, so export them before removing it.
5. **Settings** has automatic sleep (after 10 minutes to 4 hours), deep sleep, **Keep this site awake**, the safeguards and the list of sites that never sleep.

The **?** at the top of the coloured card explains how it works, and **Show me around** walks you through the controls one by one.

The toolbar icon opens a popup. To keep it open beside the page, press the pin button at the top right of the coloured card: it moves into Chrome's side panel, which you close with its X. With the panel open, clicking the icon on another tab refreshes the panel for that tab.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- Sleep has two stages. First the page is replaced by a tiny extension page, which stops its scripts, video and trackers. Then, once that page is in the background, TabTuck asks Chrome to discard it (**Deep sleep**), which frees its memory while the tab stays in the tab bar.
- Idle time counts from the moment you last left a tab. The active tab never sleeps. Pinned tabs, tabs playing audio, videos you started with sound, pages with unsaved form input (also in embedded frames) and private-window tabs are protected by default. A tab that was already open when TabTuck was installed or updated counts as "not checked yet" and stays awake until you reload it once. For the form check only a yes/no flag leaves the page, never what you typed.
- The original address is stored in the extension and also inside the sleep page itself, so a tab is not lost if one of the two disappears.
- Chrome does not tell extensions how much memory a tab uses, so TabTuck shows how many tabs are parked and in deep sleep, not a made-up number of megabytes saved.
- That is why it asks for access to all sites: it has to check forms and video on every tab before parking it. No analytics, no account, no network calls.
- At most every six hours it reads its own version number from GitHub (`raw.githubusercontent.com`) and shows a note under the coloured card when a newer version is out. Nothing about you or your pages is sent.

## Permissions

- `tabs`: read the address and title of open tabs
- `storage`: remember settings and results in this browser
- `alarms`: check on a timer which tabs are idle
- `contextMenus`: its right-click menu items
- `sidePanel`: show its panel beside the page
- `favicon`: read a site's icon from Chrome's own cache
- Site access: `http://*/*`, `https://*/*`
