# Rediradar — Redirect Inspector

See the full redirect chain of the current page, or scan a whole site and export its redirects, ready to import into HubSpot.

Version 0.5.0 · [Download rediradar.zip](https://github.com/makewavesbe/chrome-extensions/raw/main/dist/rediradar.zip) · [How to install](../../README.md#install)

<img src="../../screenshots/rediradar.png" width="300" alt="Rediradar inspecting makewaves.be, light"> <img src="../../screenshots/rediradar-dark.png" width="300" alt="Rediradar inspecting makewaves.be, dark">

## One page: the redirect route

1. Click the icon on a page to see how you got there, drawn as a route: one stop per request, with its status code (301, 302, 200…) and how long it took.
2. The part of the address that a redirect changed is marked, and the line under it says what changed: the scheme, the host, the port, the path, the query or the fragment.
3. A 307 that says Chrome switched to HTTPS itself was made by the browser, not sent by the server.
4. On a site hosted by HubSpot, each stop gets a tag saying which part of HubSpot answered: **redirect rule** (a rule in URL redirects), **forced HTTPS**, **redirect** (another HubSpot redirect) or **page**. The **HubSpot** button opens that portal's URL redirects settings. You need to be signed in to HubSpot to see them.
5. Press **Reload & trace** to record the route again. It starts from the first address, so the redirects happen again; a plain reload would only request the final page. When the route shown is not the one of the page in view, or it began with a submitted form, Rediradar reloads the page instead, so a form is never sent again by accident. Do this once right after installing.
6. **Copy** copies the route as text, with the HubSpot tags.

The **?** at the top of the coloured card explains how it works, and **Show me around** walks you through the controls one by one.

The toolbar icon opens a popup. To keep it open beside the page, press the pin button at the top right of the coloured card: it moves into Chrome's side panel, which you close with its X. With the panel open, clicking the icon on another tab refreshes the panel for that tab.

It does not work on Chrome's own pages (settings, new tab, the Chrome Web Store): Chrome blocks extensions there.

## A whole site: the site scan

<img src="../../screenshots/rediradar-scan.png" width="760" alt="Rediradar's site scan on makewaves.be, showing 10 redirects found, filtered to redirects, with HubSpot redirect rule tags">

<img src="../../screenshots/rediradar-scan-dark.png" width="760" alt="The same site scan in dark appearance">

### Run a scan

1. Open a page of the site, click the Rediradar icon and press **Scan the whole site for redirects →** under the route. The scan opens in its own tab, so it keeps running while you use other tabs. Leave that tab open until it says **Done**.
2. Check the settings in the coloured card (the defaults suit most sites), then press **Start scan**.
3. **Pause** holds the scan and **Resume** continues it. **Stop** ends it and keeps what was found so far.

| Setting | Default | What it does |
|---|---|---|
| Depth | Unlimited | How many clicks away from the start page to follow links. |
| Max addresses | No limit | Stop after this many addresses (pages, images, CSS and JS all count). |
| Use sitemap | On | Also check every address in `sitemap.xml` and the sitemaps named in `robots.txt`. This finds pages that nothing links to anymore, such as old landing pages and thank-you pages. |
| Respect robots.txt | On | Skip addresses that `robots.txt` blocks. The number skipped is shown at the end. |
| Images, CSS & JS | On | Also check images (including every `srcset` size), video, scripts, stylesheets, icons and the files a stylesheet points to. These can redirect too. |
| Render JavaScript | Off | Open each page in a real browser tab, in a separate minimised window, so that redirects and links made by scripts are found. Slower, and see the notes below. |

The scan stays on the site you started on. If the start page redirects to another host (for example `example.com` to `www.example.com`), it follows the site there. It sends four requests at a time with 150 ms between them, without cookies, so it sees the site as a visitor who is not signed in.

### Read the results

- The four tiles count everything checked, the **Redirects**, the **Chains** (two or more redirects in a row) and the **Problems** (a 404 or other error, a redirect that ends on an error, a redirect loop). Click a tile to show only those rows; type in **Filter by address** to narrow further.
- Rows are sorted with problems first, then chains, then single redirects. Problem rows are red, redirect rows yellow.
- **Status** is the first answer the address gave. **Where it goes** shows the final address and its status, with notes such as "2 hops in a row", "meta refresh redirect in the page" or "Chrome switched to HTTPS itself".
- **Source** is the HubSpot tag (see above). **Found on** is the first page that linked to the address, or `sitemap` or `start`.
- Every address in the middle of a chain gets its own row too. In `/a → /b → /c`, both `/a` and `/b` need a rule in a redirect plan.

### Export

**Export CSV** saves every address checked, one row each, with these columns: `address`, `first_status`, `redirects`, `ends_at`, `final_status`, `error`, `chain` (every hop with its code), `source`, `client_redirect_to`, `found_on`.

**Export for HubSpot** saves the redirects in the format of HubSpot's URL redirects import (in HubSpot: *Settings → Content → Domains & URLs → URL redirects*, then import a file):

| Column | Value |
|---|---|
| Original URL | the old address, in full |
| Redirect to | the final address: a path on the same site, or a full address on another one |
| Redirect type | `STANDARD` |
| Redirect style | `301` (or `302` when the site answers with a temporary 302, 303 or 307) |
| Priority | `1000000300`, so a new rule never outranks the rules you already have |
| Match query strings | `FALSE` |
| Ignore trailing slash · Ignore protocol · Disable if page exists | `TRUE` |
| Note | the text in the **HubSpot note** box, or `Redirect plan <site>` |

Rules for what goes in:

- A chain becomes one rule straight to the final address, so the plan removes the chain instead of copying it.
- Only redirects that end on a working page are exported. Redirects that end on a 404, loops and errors are left out: they need a decision about where they should go.
- Pages that redirect with a meta refresh or JavaScript are left out. They are real pages, so with *Disable if page exists* a rule for them would stay switched off. The note after export says how many there were.
- HubSpot imports 500 redirects at a time, so a larger plan downloads as several files (`-part1`, `-part2`…). Addresses longer than 140 characters are left out, because one rejected row stops the whole import. The note after export counts them.

### Making a redirect plan for a new site

The HubSpot export holds the redirects a site already has. For a move to a new site:

1. Scan the **old** site before it is switched off, and press **Export CSV**: that is the list of every old address, including the ones only the sitemap knows.
2. In a spreadsheet, keep the rows you want to redirect and fill in the new address for each one.
3. Put them in the same columns as the HubSpot table above (start from a file made with **Export for HubSpot**), and import that into the new site's portal.
4. After the new site is live, scan the old addresses again (or the new site) to check that every rule lands on a page that answers `200`, in one hop.

### Render JavaScript: when and what to know

Use it on sites that build their links or send visitors on with JavaScript. Without it, Rediradar reads the HTML the server sends, like Sitebird and most crawlers do; meta-refresh redirects are found either way.

- Each page opens in a tab in a separate minimised window that closes when the scan ends. Expect about two seconds per page.
- Those tabs run the site's own scripts and are signed in as you, with your cookies, like any tab you open. Analytics on the site will count these visits.
- Chrome slows down hidden tabs, so a script that waits a long time before redirecting can be missed.

## How accurate it is

Before release, the scan was compared with Sitebird, our desktop SEO crawler, on the same sites:

- **A test site with every kind of redirect**: 301, 302 and 308, a two-step chain, a loop, a redirect to a 404, a redirect on an image, a redirect to another host, a query string, a trailing slash, a meta refresh, an address blocked by `robots.txt`, and a redirect page that only the sitemap lists. Rediradar found the same final address, status and number of hops as Sitebird for every one, and also found the sitemap-only redirect.
- **makewaves.be**: Rediradar found all 660 addresses Sitebird found, the same 8 redirects and the same 5 404 pages, plus 75 addresses Sitebird did not see. 13 of those are pages listed only in the sitemap (old landing and thank-you pages), 61 are images, scripts and links on those pages (including 2 more redirects), and 1 is an RSS feed link.
- **A test site with a JavaScript redirect and a link added by a script**: with **Render JavaScript** on, both were found; with it off, neither was, which is expected.

## Limits

- Everything the scan finds is kept in the scan tab. Closing the tab, or reloading it, loses the results, so export first.
- Very large sites (tens of thousands of addresses) are slow in a browser tab and use a lot of memory. For those, and for a full SEO audit, use Sitebird.
- The scan only sees what a visitor who is not signed in sees. Pages behind a login are not checked.
- A redirect that depends on the visitor (language, country, device, cookies) is recorded as it answered this browser.
- The HubSpot file follows the columns of HubSpot's sample import file and of redirect plans made by hand; it was not imported into a portal as part of these tests. Try a small file first.

## How it works

- For a single page, Rediradar watches top-level navigation through Chrome's `webRequest` API and records each redirect step. It only observes: it does not change, block or reroute anything.
- For a site scan, the scan tab requests each address itself, and `webRequest` reports every redirect step of those requests with its status code and headers. HubSpot's own response headers (`x-hs-portal-id`, `x-hs-mapping-id`, `x-hs-cfworker-meta`) say which portal and which part of HubSpot answered.
- Links are read from the HTML of each page: links, iframes, canonical, AMP, pagination, translations and author links, and, when *Images, CSS & JS* is on, every image, `srcset` size, video, script, stylesheet, icon and the `url()` references in stylesheets.
- That is why it asks for access to all sites: a redirect can pass through any domain, and Chrome only reports requests to extensions that may see that domain.
- The latest single-page trace per tab is kept in session storage, so it survives Chrome putting the extension to sleep and is gone when Chrome closes. Scan results are never stored.
- At most every six hours it reads its own version number from GitHub (`raw.githubusercontent.com`) and shows a note under the coloured card when a newer version is out. Nothing about you or your pages is sent.

## Permissions

- `activeTab`: access to the current tab, only after you click the icon
- `storage`: remember settings and results in this browser
- `webRequest`: observe page navigation and the scan's own requests (read-only)
- `sidePanel`: show its panel beside the page
- `scripting`: with **Render JavaScript** on, read the links of each rendered page
- Site access: `<all_urls>`
