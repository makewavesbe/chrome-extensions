# Rediradar — Redirect Inspector

See the full redirect chain of the current page, with status codes and timing.

Version 0.2.3 · [Download rediradar.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/rediradar.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/rediradar.png" width="380" alt="Rediradar inspecting makewaves.be">

## How to use it

1. Click the icon on a page to see how you got there: every hop with its status code (301, 302, 200…) and how long it took.
2. Press **Reload & trace** to load the page again and record the complete chain. Do this once right after installing.
3. The copy button copies the path as text.

Rediradar opens in a popup. To get the side panel instead, right-click its toolbar icon and switch **Use side panel by default**.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- Rediradar watches top-level page navigation through Chrome's `webRequest` API and records each redirect step. It only observes: it does not change, block or reroute anything.
- That is why it asks for access to all sites: a redirect can pass through any domain, and Chrome only reports requests to extensions that may see that domain.
- The latest trace per tab is kept in local storage so it survives Chrome putting the extension to sleep.

## Permissions

- `activeTab`: access to the current tab, only after you click the icon
- `contextMenus`: the right-click option **Use side panel by default**
- `storage`: remember settings and results in this browser
- `webRequest`: observe page navigation (read-only)
- `sidePanel`: show its panel beside the page
- Site access: `<all_urls>`
