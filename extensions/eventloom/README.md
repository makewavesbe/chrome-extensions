# Eventloom — Data Layer Inspector

See what a site pushes to its dataLayer: GTM, GA4, ecommerce and consent events.

Version 0.1.4 · [Download eventloom.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/eventloom.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/eventloom.png" width="380" alt="Eventloom inspecting makewaves.be">

## How to use it

1. Open the page you want to check and click the Eventloom icon. The side panel lists every event already in the `dataLayer`.
2. Use the **All / Issues / Commerce / Consent** tabs, the search box or the layer menu to narrow the timeline.
3. Press **Start live**, then click around the site. New `dataLayer.push()` calls appear as they happen.
4. **Export** saves the timeline as a JSON file on your computer.
5. After you navigate to another page, click the icon again: Chrome withdraws access on navigation.

Eventloom opens in the side panel. To get a popup instead, right-click its toolbar icon and switch **Use side panel by default**.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## How it works

- Clicking the icon gives Eventloom temporary access to that one tab (Chrome's `activeTab`). It then injects a small script that reads the standard `dataLayer` plus any custom layer names it finds in the page's tag scripts, up to the latest 500 entries per layer.
- It sorts entries into commerce, consent, GTM/gtag, page and custom events, flags common GA4 ecommerce mistakes and keys that look like personal data, and collects GTM, GA, Ads and Floodlight IDs from script and iframe URLs.
- Live capture wraps each layer's `push` function for as long as it runs. The page's own function is called first, and the original is restored when you stop or close the panel.
- Nothing runs on a page until you click the icon, and nothing leaves your browser.

## Permissions

- `activeTab`: access to the current tab, only after you click the icon
- `contextMenus`: the right-click option **Use side panel by default**
- `scripting`: run its reader script in that tab
- `sidePanel`: show its panel beside the page
- `storage`: remember settings and results in this browser
- No standing access to any website.
