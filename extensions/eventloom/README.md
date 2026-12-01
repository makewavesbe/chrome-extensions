# Eventloom — Data Layer Inspector

See what a site pushes to its dataLayer: GTM, GA4, ecommerce and consent events.

Version 0.3.0 · [Download eventloom.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/eventloom.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/eventloom.png" width="300" alt="Eventloom inspecting makewaves.be, light"> <img src="../../screenshots/eventloom-dark.png" width="300" alt="Eventloom inspecting makewaves.be, dark">

## How to use it

1. Open the page you want to check and click the Eventloom icon. Every event already in the `dataLayer` is listed as a log: time, event name and layer, one line each. The top card shows how many there are, with one tick per event (commerce and consent events are the tall ones).
2. Use the **All / Problems / Commerce / Consent** tabs, the search field or the layer menu to narrow the log.
3. Click an event to see its data under it. A problem is written on the event's line and again on the key it concerns; a required key that is absent is shown as an empty slot marked "missing".
4. Press the pin button first so Eventloom stays open, then **Start live** and click around the site. New `dataLayer.push()` calls arrive at the bottom of the log, and events you opened stay open. **Clear** empties the log while live, so you can isolate what one click sends. **Stop live** ends the capture.
5. **Export** saves the log as a JSON file on your computer. **Rescan** reads the page again; it is switched off while a live capture runs. A page with more than 500 entries shows the latest 500 and says so.
6. After you navigate to another page, click the icon again: Chrome withdraws access on navigation.

The **?** at the top of the coloured card explains how it works, and **Show me around** walks you through the controls one by one.

The toolbar icon opens a popup. To keep it open beside the page, press the pin button at the top right of the coloured card: it moves into Chrome's side panel, which you close with its X. With the panel open, clicking the icon on another tab refreshes the panel for that tab.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- Clicking the icon gives Eventloom temporary access to that one tab (Chrome's `activeTab`). It then injects a small script that reads the standard `dataLayer` plus any custom layer names it finds in the page's tag scripts, up to the latest 500 entries per layer.
- It sorts entries into commerce, consent, GTM/gtag, page and custom events, flags common GA4 ecommerce mistakes and keys that look like personal data (hashed values such as `hashed_email` are left alone), and collects GTM, GA, Ads and Floodlight IDs from script and iframe URLs.
- Live capture wraps each layer's `push` function for as long as it runs. The page's own function is called first, a fault inside Eventloom can never break the page's own call, and the original is restored when you stop or close Eventloom.
- Nothing runs on a page until you click the icon, and nothing from the page leaves your browser.
- At most every six hours it reads its own version number from GitHub (`raw.githubusercontent.com`) and shows a note under the coloured card when a newer version is out. Nothing about you or your pages is sent.

## Permissions

- `activeTab`: access to the current tab, only after you click the icon
- `scripting`: run its reader script in that tab
- `sidePanel`: show its panel beside the page
- `storage`: remember settings and results in this browser
- No standing access to any website.
