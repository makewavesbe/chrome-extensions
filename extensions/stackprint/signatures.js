(() => {
  const signatures = [
    {
      id: "hubspot",
      name: "HubSpot",
      category: "Platform",
      summary: "CMS, CRM, forms, analytics, or marketing tools",
      rules: [
        { source: "urls", pattern: "(?:^|\\.)hs-scripts\\.com|(?:^|\\.)hubspot\\.com|(?:^|\\.)hubspot\\.net|hs-analytics\\.net|hsforms\\.net|hubspotusercontent", weight: 96, evidence: "HubSpot asset" },
        { source: "markers", pattern: "hs_cos_wrapper|hs-content-id|hbspt\\.forms", weight: 92, evidence: "HubSpot page marker" },
        { source: "globals", pattern: "^_hsq$|^hbspt$|^HubSpotConversations$", weight: 92, evidence: "HubSpot runtime" },
        { source: "cookies", pattern: "^hubspotutk$|^__hstc$|^__hssc$|^__hssrc$", weight: 75, evidence: "HubSpot cookie name" }
      ]
    },
    {
      id: "wordpress",
      name: "WordPress",
      category: "Platform",
      summary: "Content management system",
      rules: [
        { source: "metaGenerators", pattern: "WordPress", weight: 100, evidence: "Generator metadata" },
        { source: "urls", pattern: "/wp-(?:content|includes)/|/wp-json(?:/|$)", weight: 92, evidence: "WordPress resource" },
        { source: "bodyClasses", pattern: "(?:^|\\s)(?:wp-|wordpress)", weight: 64, evidence: "WordPress body class" }
      ]
    },
    {
      id: "woocommerce",
      name: "WooCommerce",
      category: "Platform",
      summary: "WordPress commerce platform",
      rules: [
        { source: "urls", pattern: "/plugins/woocommerce/|[?&]wc-ajax=", weight: 94, evidence: "WooCommerce resource" },
        { source: "markers", pattern: "woocommerce|wc_cart_fragments", weight: 90, evidence: "WooCommerce page marker" },
        { source: "bodyClasses", pattern: "(?:^|\\s)woocommerce(?:-|\\s|$)", weight: 88, evidence: "WooCommerce body class" }
      ]
    },
    {
      id: "shopify",
      name: "Shopify",
      category: "Platform",
      summary: "Hosted commerce platform",
      rules: [
        { source: "urls", pattern: "cdn\\.shopify\\.com|/cdn/shop/|shopifycloud", weight: 96, evidence: "Shopify storefront asset" },
        { source: "globals", pattern: "^Shopify$|^ShopifyAnalytics$", weight: 96, evidence: "Shopify runtime" },
        { source: "metaNames", pattern: "shopify-checkout-api-token|shopify-digital-wallet", weight: 96, evidence: "Shopify metadata" }
      ]
    },
    {
      id: "webflow",
      name: "Webflow",
      category: "Platform",
      summary: "Visual website platform",
      rules: [
        { source: "metaGenerators", pattern: "Webflow", weight: 100, evidence: "Generator metadata" },
        { source: "urls", pattern: "website-files\\.com|webflow\\.com", weight: 78, evidence: "Webflow asset" },
        { source: "markers", pattern: "data-wf-page|data-wf-site", weight: 96, evidence: "Webflow document marker" }
      ]
    },
    {
      id: "squarespace",
      name: "Squarespace",
      category: "Platform",
      summary: "Hosted website platform",
      rules: [
        { source: "metaGenerators", pattern: "Squarespace", weight: 100, evidence: "Generator metadata" },
        { source: "urls", pattern: "static1\\.squarespace\\.com|squarespace-cdn\\.com", weight: 94, evidence: "Squarespace asset" },
        { source: "globals", pattern: "^Squarespace$", weight: 92, evidence: "Squarespace runtime" }
      ]
    },
    {
      id: "drupal",
      name: "Drupal",
      category: "Platform",
      summary: "Content management system",
      rules: [
        { source: "metaGenerators", pattern: "Drupal", weight: 100, evidence: "Generator metadata" },
        { source: "urls", pattern: "/sites/(?:default|all)/files/|/core/(?:assets|modules)/", weight: 88, evidence: "Drupal resource" },
        { source: "globals", pattern: "^Drupal$", weight: 94, evidence: "Drupal runtime" }
      ]
    },
    {
      id: "nextjs",
      name: "Next.js",
      category: "Framework",
      summary: "React application framework",
      rules: [
        { source: "scriptIds", pattern: "^__NEXT_DATA__$", weight: 100, evidence: "Next.js data script" },
        { source: "urls", pattern: "/_next/(?:static|image)/", weight: 96, evidence: "Next.js asset" },
        { source: "globals", pattern: "^__NEXT_DATA__$", weight: 96, evidence: "Next.js runtime" }
      ]
    },
    {
      id: "react",
      name: "React",
      category: "Framework",
      summary: "Component-based UI library",
      rules: [
        { source: "markers", pattern: "data-reactroot|data-reactid|^react-root$|^react-fiber$", weight: 100, evidence: "React DOM marker" },
        { source: "globals", pattern: "^React$", weight: 88, evidence: "React runtime" },
        { source: "scriptIds", pattern: "^__NEXT_DATA__$", weight: 86, evidence: "Next.js React marker" },
        { source: "urls", pattern: "/_next/static/", weight: 72, evidence: "Next.js React asset" }
      ]
    },
    {
      id: "nuxt",
      name: "Nuxt",
      category: "Framework",
      summary: "Vue application framework",
      rules: [
        { source: "scriptIds", pattern: "^__NUXT_DATA__$", weight: 100, evidence: "Nuxt data script" },
        { source: "urls", pattern: "/_nuxt/", weight: 96, evidence: "Nuxt asset" },
        { source: "globals", pattern: "^__NUXT__$", weight: 96, evidence: "Nuxt runtime" }
      ]
    },
    {
      id: "vue",
      name: "Vue.js",
      category: "Framework",
      summary: "Progressive UI framework",
      rules: [
        { source: "markers", pattern: "data-v-[a-f0-9]{6,}|data-v-app", weight: 94, evidence: "Vue DOM marker" },
        { source: "globals", pattern: "^Vue$|^__VUE__$", weight: 84, evidence: "Vue runtime" },
        { source: "urls", pattern: "/_nuxt/", weight: 74, evidence: "Nuxt Vue asset" }
      ]
    },
    {
      id: "angular",
      name: "Angular",
      category: "Framework",
      summary: "Application framework",
      rules: [
        { source: "markers", pattern: "ng-version|ng-app|_nghost-|_ngcontent-", weight: 96, evidence: "Angular DOM marker" },
        { source: "globals", pattern: "^ng$|^angular$", weight: 88, evidence: "Angular runtime" }
      ]
    },
    {
      id: "sveltekit",
      name: "SvelteKit",
      category: "Framework",
      summary: "Svelte application framework",
      rules: [
        { source: "markers", pattern: "data-sveltekit", weight: 98, evidence: "SvelteKit document marker" },
        { source: "urls", pattern: "/_app/immutable/", weight: 96, evidence: "SvelteKit asset" },
        { source: "globals", pattern: "^__sveltekit_", weight: 90, evidence: "SvelteKit runtime" }
      ]
    },
    {
      id: "jquery",
      name: "jQuery",
      category: "Framework",
      summary: "JavaScript utility library",
      rules: [
        { source: "urls", pattern: "(?:^|[/.-])jquery(?:[.-]|/).*\\.js", weight: 91, evidence: "jQuery script" },
        { source: "globals", pattern: "^jQuery$", weight: 94, evidence: "jQuery runtime" }
      ]
    },
    {
      id: "gtm",
      name: "Google Tag Manager",
      category: "Analytics",
      summary: "Tag management container",
      rules: [
        { source: "urls", pattern: "googletagmanager\\.com/gtm\\.js", weight: 100, evidence: "GTM script" },
        { source: "tagIds", pattern: "^GTM-[A-Z0-9]+$", weight: 100, evidence: "GTM container ID" },
        { source: "globals", pattern: "^google_tag_manager$", weight: 88, evidence: "GTM runtime" }
      ]
    },
    {
      id: "ga4",
      name: "Google Analytics 4",
      category: "Analytics",
      summary: "Web and app analytics",
      rules: [
        { source: "tagIds", pattern: "^G-[A-Z0-9]+$", weight: 100, evidence: "GA4 measurement ID" },
        { source: "urls", pattern: "google-analytics\\.com/g/collect|googletagmanager\\.com/gtag/js\\?id=G-", weight: 96, evidence: "GA4 request" },
        { source: "globals", pattern: "^gtag$", weight: 35, evidence: "Google tag runtime" }
      ]
    },
    {
      id: "adobe-analytics",
      name: "Adobe Analytics",
      category: "Analytics",
      summary: "Enterprise digital analytics",
      rules: [
        { source: "urls", pattern: "omtrdc\\.net|2o7\\.net|/AppMeasurement(?:\\.min)?\\.js", weight: 94, evidence: "Adobe Analytics resource" },
        { source: "globals", pattern: "^s_account$|^AppMeasurement$", weight: 90, evidence: "Adobe Analytics runtime" }
      ]
    },
    {
      id: "matomo",
      name: "Matomo",
      category: "Analytics",
      summary: "Privacy-focused web analytics",
      rules: [
        { source: "urls", pattern: "/matomo\\.js|/piwik\\.js|matomo\\.php|piwik\\.php", weight: 94, evidence: "Matomo resource" },
        { source: "globals", pattern: "^_paq$|^Matomo$", weight: 90, evidence: "Matomo runtime" }
      ]
    },
    {
      id: "plausible",
      name: "Plausible",
      category: "Analytics",
      summary: "Lightweight privacy analytics",
      rules: [
        { source: "urls", pattern: "(?:^|//)plausible\\.io/js/", weight: 94, evidence: "Plausible resource" },
        { source: "markers", pattern: "^plausible-script$", weight: 92, evidence: "Plausible script tag" },
        { source: "globals", pattern: "^plausible$", weight: 90, evidence: "Plausible runtime" }
      ]
    },
    {
      id: "clarity",
      name: "Microsoft Clarity",
      category: "Analytics",
      summary: "Session analytics and heatmaps",
      rules: [
        { source: "urls", pattern: "clarity\\.ms/(?:tag|collect)/", weight: 98, evidence: "Clarity resource" },
        { source: "globals", pattern: "^clarity$", weight: 92, evidence: "Clarity runtime" },
        { source: "cookies", pattern: "^_clck$|^_clsk$", weight: 82, evidence: "Clarity cookie name" }
      ]
    },
    {
      id: "hotjar",
      name: "Hotjar",
      category: "Analytics",
      summary: "Behavior analytics and feedback",
      rules: [
        { source: "urls", pattern: "static\\.hotjar\\.com|script\\.hotjar\\.com", weight: 98, evidence: "Hotjar script" },
        { source: "globals", pattern: "^hj$|^_hjSettings$", weight: 94, evidence: "Hotjar runtime" },
        { source: "cookies", pattern: "^_hj", weight: 78, evidence: "Hotjar cookie name" }
      ]
    },
    {
      id: "onetrust",
      name: "OneTrust",
      category: "Consent",
      summary: "Consent management platform",
      rules: [
        { source: "urls", pattern: "cdn\\.cookielaw\\.org|onetrust\\.com", weight: 98, evidence: "OneTrust resource" },
        { source: "markers", pattern: "onetrust-|optanon", weight: 94, evidence: "OneTrust page marker" },
        { source: "globals", pattern: "^OneTrust$|^OptanonWrapper$", weight: 96, evidence: "OneTrust runtime" },
        { source: "cookies", pattern: "^OptanonConsent$|^OptanonAlertBoxClosed$", weight: 88, evidence: "OneTrust cookie name" }
      ]
    },
    {
      id: "cookiebot",
      name: "Cookiebot",
      category: "Consent",
      summary: "Consent management platform",
      rules: [
        { source: "urls", pattern: "consent\\.cookiebot\\.com|cookiebot\\.com/uc\\.js", weight: 98, evidence: "Cookiebot resource" },
        { source: "globals", pattern: "^Cookiebot$", weight: 96, evidence: "Cookiebot runtime" },
        { source: "cookies", pattern: "^CookieConsent$", weight: 86, evidence: "Cookiebot cookie name" }
      ]
    },
    {
      id: "didomi",
      name: "Didomi",
      category: "Consent",
      summary: "Consent and preference management",
      rules: [
        { source: "urls", pattern: "sdk\\.privacy-center\\.org|didomi\\.io", weight: 98, evidence: "Didomi resource" },
        { source: "globals", pattern: "^Didomi$|^didomiOnReady$", weight: 96, evidence: "Didomi runtime" },
        { source: "cookies", pattern: "^didomi_token$", weight: 82, evidence: "Didomi cookie name" }
      ]
    },
    {
      id: "cookieyes",
      name: "CookieYes",
      category: "Consent",
      summary: "Cookie consent platform",
      rules: [
        { source: "urls", pattern: "cdn-cookieyes\\.com|cookieyes\\.com", weight: 96, evidence: "CookieYes resource" },
        { source: "cookies", pattern: "^cookieyes-consent$", weight: 90, evidence: "CookieYes cookie name" },
        { source: "markers", pattern: "cky-consent|cookieyes", weight: 88, evidence: "CookieYes page marker" }
      ]
    },
    {
      id: "meta-pixel",
      name: "Meta Pixel",
      category: "Marketing",
      summary: "Meta advertising and conversion tracking",
      rules: [
        { source: "urls", pattern: "connect\\.facebook\\.net/.*/fbevents\\.js|facebook\\.com/tr/", weight: 100, evidence: "Meta Pixel resource" },
        { source: "globals", pattern: "^fbq$|^_fbq$", weight: 96, evidence: "Meta Pixel runtime" },
        { source: "cookies", pattern: "^_fbp$|^_fbc$", weight: 82, evidence: "Meta Pixel cookie name" }
      ]
    },
    {
      id: "linkedin-insight",
      name: "LinkedIn Insight Tag",
      category: "Marketing",
      summary: "LinkedIn conversion tracking",
      rules: [
        { source: "urls", pattern: "snap\\.licdn\\.com/li\\.lms-analytics/insight", weight: 100, evidence: "LinkedIn Insight script" },
        { source: "globals", pattern: "^_linkedin_partner_id$|^_linkedin_data_partner_ids$", weight: 96, evidence: "LinkedIn Insight runtime" },
        { source: "cookies", pattern: "^li_fat_id$", weight: 84, evidence: "LinkedIn cookie name" }
      ]
    },
    {
      id: "tiktok-pixel",
      name: "TikTok Pixel",
      category: "Marketing",
      summary: "TikTok advertising and conversion tracking",
      rules: [
        { source: "urls", pattern: "analytics\\.tiktok\\.com/.*/pixel", weight: 100, evidence: "TikTok Pixel resource" },
        { source: "globals", pattern: "^ttq$", weight: 96, evidence: "TikTok Pixel runtime" },
        { source: "cookies", pattern: "^_ttp$", weight: 82, evidence: "TikTok cookie name" }
      ]
    },
    {
      id: "pinterest-tag",
      name: "Pinterest Tag",
      category: "Marketing",
      summary: "Pinterest advertising and conversion tracking",
      rules: [
        { source: "urls", pattern: "s\\.pinimg\\.com/ct/core\\.js|ct\\.pinterest\\.com", weight: 100, evidence: "Pinterest Tag resource" },
        { source: "globals", pattern: "^pintrk$", weight: 96, evidence: "Pinterest Tag runtime" },
        { source: "cookies", pattern: "^_pin_unauth$", weight: 82, evidence: "Pinterest cookie name" }
      ]
    },
    {
      id: "google-ads",
      name: "Google Ads",
      category: "Marketing",
      summary: "Google advertising and conversion tracking",
      rules: [
        { source: "tagIds", pattern: "^AW-[0-9]+$", weight: 100, evidence: "Google Ads conversion ID" },
        { source: "urls", pattern: "googleadservices\\.com/pagead/conversion|googletagmanager\\.com/gtag/js\\?id=AW-", weight: 98, evidence: "Google Ads resource" },
        { source: "cookies", pattern: "^_gcl_", weight: 78, evidence: "Google Ads cookie name" }
      ]
    },
    {
      id: "microsoft-ads",
      name: "Microsoft Advertising UET",
      category: "Marketing",
      summary: "Microsoft advertising conversion tracking",
      rules: [
        { source: "urls", pattern: "bat\\.bing\\.com/bat\\.js|bat\\.bing\\.com/action", weight: 100, evidence: "Microsoft UET resource" },
        { source: "globals", pattern: "^uetq$|^UET$", weight: 94, evidence: "Microsoft UET runtime" }
      ]
    },
    {
      id: "klaviyo",
      name: "Klaviyo",
      category: "Marketing",
      summary: "Email and ecommerce marketing automation",
      rules: [
        { source: "urls", pattern: "static\\.klaviyo\\.com|static-tracking\\.klaviyo\\.com", weight: 98, evidence: "Klaviyo resource" },
        { source: "globals", pattern: "^klaviyo$|^_learnq$", weight: 94, evidence: "Klaviyo runtime" },
        { source: "cookies", pattern: "^__kla_id$", weight: 82, evidence: "Klaviyo cookie name" }
      ]
    },
    {
      id: "intercom",
      name: "Intercom",
      category: "Marketing",
      summary: "Customer messaging platform",
      rules: [
        { source: "urls", pattern: "widget\\.intercom\\.io|js\\.intercomcdn\\.com", weight: 98, evidence: "Intercom resource" },
        { source: "globals", pattern: "^Intercom$", weight: 96, evidence: "Intercom runtime" },
        { source: "cookies", pattern: "^intercom-", weight: 80, evidence: "Intercom cookie name" }
      ]
    },
    {
      id: "cloudflare",
      name: "Cloudflare",
      category: "Infrastructure",
      summary: "CDN, proxy, and edge security",
      rules: [
        { source: "urls", pattern: "/cdn-cgi/|challenges\\.cloudflare\\.com", weight: 94, evidence: "Cloudflare edge resource" },
        { source: "cookies", pattern: "^__cf_bm$|^cf_clearance$", weight: 92, evidence: "Cloudflare cookie name" }
      ]
    },
    {
      id: "cloudfront",
      name: "Amazon CloudFront",
      category: "Infrastructure",
      summary: "Content delivery network",
      rules: [
        { source: "urls", pattern: "\\.cloudfront\\.net(?:/|$)", weight: 98, evidence: "CloudFront asset" }
      ]
    },
    {
      id: "vercel",
      name: "Vercel",
      category: "Infrastructure",
      summary: "Frontend cloud platform",
      rules: [
        { source: "urls", pattern: "(?:^|\\.)vercel-insights\\.com|/_vercel/", weight: 90, evidence: "Vercel resource" },
        { source: "cookies", pattern: "^_vercel_", weight: 84, evidence: "Vercel cookie name" }
      ]
    },
    {
      id: "jsdelivr",
      name: "jsDelivr",
      category: "Infrastructure",
      summary: "Open-source asset CDN",
      rules: [
        { source: "urls", pattern: "cdn\\.jsdelivr\\.net", weight: 100, evidence: "jsDelivr asset" }
      ]
    },
    {
      id: "unpkg",
      name: "UNPKG",
      category: "Infrastructure",
      summary: "npm package CDN",
      rules: [
        { source: "urls", pattern: "(?:^|\\.)unpkg\\.com", weight: 100, evidence: "UNPKG asset" }
      ]
    },
    {
      id: "google-fonts",
      name: "Google Fonts",
      category: "Fonts",
      summary: "Hosted web font service",
      rules: [
        { source: "urls", pattern: "fonts\\.googleapis\\.com|fonts\\.gstatic\\.com", weight: 100, evidence: "Google Fonts resource" }
      ]
    },
    {
      id: "adobe-fonts",
      name: "Adobe Fonts",
      category: "Fonts",
      summary: "Hosted web font service",
      rules: [
        { source: "urls", pattern: "use\\.typekit\\.net|p\\.typekit\\.net", weight: 100, evidence: "Adobe Fonts resource" }
      ]
    },
    {
      id: "font-awesome",
      name: "Font Awesome",
      category: "Fonts",
      summary: "Icon font and SVG toolkit",
      rules: [
        { source: "urls", pattern: "kit\\.fontawesome\\.com|fontawesome[^/]*\\.(?:css|js|woff)", weight: 96, evidence: "Font Awesome resource" },
        { source: "fontFamilies", pattern: "Font Awesome", weight: 94, evidence: "Loaded font family" }
      ]
    }
  ];

  globalThis.StackprintSignatures = Object.freeze(signatures);
})();
