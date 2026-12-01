# Rediradar — Redirect Inspector

See the full redirect chain of the current page, with status codes and timing.

Version 0.4.0 · [Download rediradar.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/rediradar.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/rediradar.png" width="300" alt="Rediradar inspecting makewaves.be, light"> <img src="../../screenshots/rediradar-dark.png" width="300" alt="Rediradar inspecting makewaves.be, dark">

## How to use it

1. Click the icon on a page to see how you got there, drawn as a route: one stop per request, with its status code (301, 302, 200…) and how long it took.
2. The part of the address that a redirect changed is marked, and the line under it says what changed: the scheme, the host, the port, the path, the query or the fragment.
3. A 307 that says Chrome switched to HTTPS itself was made by the browser, not sent by the server.
4. Press **Reload & trace** to record the route again. It starts from the first address, so the redirects happen again; a plain reload would only request the final page. When the route shown is not the one of the page in view, or it began with a submitted form, Rediradar reloads the page instead, so a form is never sent again by accident. Do this once right after installing.
5. **Copy** copies the route as text.

The **?** at the top of the coloured card explains how it works, and **Show me around** walks you through the controls one by one.

The toolbar icon opens a popup. To keep it open beside the page, press the pin button at the top right of the coloured card: it moves into Chrome's side panel, which you close with its X. With the panel open, clicking the icon on another tab refreshes the panel for that tab.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- Rediradar watches top-level page navigation through Chrome's `webRequest` API and records each redirect step. It only observes: it does not change, block or reroute anything.
- That is why it asks for access to all sites: a redirect can pass through any domain, and Chrome only reports requests to extensions that may see that domain.
- The latest trace per tab is kept in session storage, so it survives Chrome putting the extension to sleep and is gone when Chrome closes.
- At most every six hours it reads its own version number from GitHub (`raw.githubusercontent.com`) and shows a note under the coloured card when a newer version is out. Nothing about you or your pages is sent.

## Permissions

- `activeTab`: access to the current tab, only after you click the icon
- `storage`: remember settings and results in this browser
- `webRequest`: observe page navigation (read-only)
- `sidePanel`: show its panel beside the page
- Site access: `<all_urls>`
