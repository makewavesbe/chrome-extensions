/*
 * Validation ruleset — reconciled against Google's live structured-data docs
 * (developers.google.com/search/docs/appearance/structured-data) on 2026-07-23.
 *
 * `required`    → error if missing/empty.
 * `oneOf`       → error if none of the group is present.
 * `recommended` → warning if missing (Google lists it as recommended).
 * `nested`      → apply required-checks to a sub-object (or array of them).
 *                 With `type`, the sub-rule only applies to children of that
 *                 type (or with no @type); a child that declares another type
 *                 is checked against that type's own rule instead.
 *
 * This is a documented-guideline check, NOT Google's proprietary eligibility
 * verdict. Use the "Rich Results Test" button for the authoritative answer.
 * Types not listed here get generic Schema.org checks only.
 *
 * Deprecations noted below reflect features Google no longer surfaces as rich
 * results; the markup is still valid Schema.org, so the checks are retained.
 */
window.SCHEMA_RULES = {
  // Product snippet. (Merchant-listing experiences additionally want image,
  // priceCurrency, etc.; those aren't required for the basic snippet.)
  Product: {
    required: ["name"],
    oneOf: [["offers", "review", "aggregateRating"]],
    recommended: ["aggregateRating", "offers", "review"],
    nested: {
      // Offer requires price; priceCurrency is only recommended for a snippet.
      offers: { type: "Offer", required: ["price"] }
    }
  },

  Offer: {
    required: ["price"],
    recommended: ["priceCurrency", "availability", "priceValidUntil"]
  },

  AggregateOffer: {
    required: ["lowPrice", "priceCurrency"],
    recommended: ["highPrice", "offerCount"]
  },

  AggregateRating: {
    required: ["ratingValue"],
    oneOf: [["ratingCount", "reviewCount"]],
    recommended: ["bestRating", "worstRating"]
  },

  Review: {
    required: ["author", "reviewRating"],
    recommended: ["datePublished"],
    nested: {
      reviewRating: { required: ["ratingValue"] }
    }
  },

  Recipe: {
    required: ["name", "image"],
    recommended: [
      "aggregateRating", "author", "cookTime", "datePublished", "description",
      "keywords", "nutrition", "prepTime", "recipeCategory", "recipeCuisine",
      "recipeIngredient", "recipeInstructions", "recipeYield", "totalTime", "video"
    ]
  },

  Article: {
    // Google: "There are no required properties." Recommended only.
    recommended: ["author", "dateModified", "datePublished", "headline", "image"]
  },

  BreadcrumbList: {
    required: ["itemListElement"],
    // ListItem.item is also required by Google EXCEPT on the last crumb, which
    // legitimately omits it — so we don't hard-require item here to avoid false
    // errors, and only enforce the always-required name + position.
    nested: {
      itemListElement: { required: ["name", "position"] }
    }
  },

  ListItem: {
    required: ["position"],
    recommended: ["name", "item"]
  },

  FAQPage: {
    deprecated: "Google no longer shows FAQ rich results (since 2026-05-07). The markup is valid, but it won't produce a rich result in Google Search.",
    required: ["mainEntity"],
    nested: {
      mainEntity: { required: ["name", "acceptedAnswer"] }
    }
  },

  Question: {
    required: ["name", "acceptedAnswer"],
    nested: {
      acceptedAnswer: { required: ["text"] }
    }
  },

  // location is required; we don't hard-require location.address because online
  // events use a VirtualLocation (url, no address) — that would false-error.
  Event: {
    required: ["name", "startDate", "location"],
    recommended: [
      "description", "endDate", "eventStatus", "image",
      "offers", "organizer", "performer", "previousStartDate"
    ]
  },

  JobPosting: {
    required: ["title", "description", "hiringOrganization", "datePosted"],
    oneOf: [["jobLocation", "applicantLocationRequirements", "jobLocationType"]],
    recommended: [
      "applicantLocationRequirements", "baseSalary", "directApply",
      "employmentType", "identifier", "jobLocationType", "validThrough"
    ]
  },

  Organization: {
    // Google: "There are no required properties." Recommended only.
    recommended: [
      "name", "url", "logo", "sameAs", "contactPoint",
      "address", "email", "telephone", "legalName", "description"
    ]
  },

  LocalBusiness: {
    required: ["name", "address"],
    recommended: [
      "aggregateRating", "geo", "menu", "openingHoursSpecification",
      "priceRange", "review", "servesCuisine", "telephone", "url"
    ]
  },

  VideoObject: {
    required: ["name", "thumbnailUrl", "uploadDate"],
    recommended: [
      "contentUrl", "description", "duration", "embedUrl",
      "expires", "interactionStatistic"
    ]
  },

  // Carousel wrapper.
  ItemList: {
    required: ["itemListElement"],
    nested: {
      itemListElement: { required: ["position"] }
    }
  },

  Course: {
    required: ["name", "description", "provider"],
    recommended: ["offers", "hasCourseInstance", "url", "image", "aggregateRating"]
  },

  Dataset: {
    required: ["name", "description"],
    recommended: [
      "creator", "license", "url", "keywords", "identifier", "distribution",
      "temporalCoverage", "spatialCoverage", "variableMeasured",
      "includedInDataCatalog", "sameAs", "version", "isAccessibleForFree", "citation"
    ]
  },

  QAPage: {
    required: ["mainEntity"],
    nested: {
      // A QAPage's Question needs name + answerCount, and an accepted/suggested answer.
      mainEntity: { required: ["name", "answerCount"] }
    }
  },

  DiscussionForumPosting: {
    required: ["author", "datePublished"],
    oneOf: [["text", "image", "video"]],
    recommended: [
      "headline", "url", "dateModified", "interactionStatistic",
      "comment", "commentCount", "sharedContent", "isPartOf"
    ]
  },

  // Image metadata / licensable images.
  ImageObject: {
    required: ["contentUrl"],
    oneOf: [["creator", "creditText", "copyrightNotice", "license"]],
    recommended: ["acquireLicensePage", "creator", "creditText", "copyrightNotice", "license"]
  },

  Movie: {
    required: ["name", "image"],
    recommended: ["aggregateRating", "dateCreated", "director", "review"]
  },

  ProfilePage: {
    required: ["mainEntity"],
    recommended: ["dateCreated", "dateModified"],
    nested: {
      mainEntity: { required: ["name"] }
    }
  },

  SoftwareApplication: {
    required: ["name", "offers"],
    oneOf: [["aggregateRating", "review"]],
    recommended: ["applicationCategory", "operatingSystem"],
    nested: {
      offers: { type: "Offer", required: ["price"] }
    }
  },

  Book: {
    required: ["name", "author"],
    recommended: ["url", "sameAs", "workExample", "isbn", "datePublished", "bookEdition", "inLanguage"]
  },

  ClaimReview: {
    required: ["claimReviewed", "reviewRating", "url"],
    recommended: ["author", "itemReviewed"],
    nested: {
      reviewRating: { required: ["ratingValue"] }
    }
  },

  EmployerAggregateRating: {
    required: ["itemReviewed", "ratingValue", "ratingCount"]
  },

  // Limited-access (Hotel Center Early Adopters); geo lat/long usually nested
  // under `geo`, so we don't hard-require them here to avoid false errors.
  VacationRental: {
    required: ["name", "identifier", "image", "containsPlace"],
    recommended: [
      "address", "description", "aggregateRating", "review",
      "checkinTime", "checkoutTime", "brand", "knowsLanguage", "geo"
    ]
  },

  MathSolver: {
    required: ["url", "usageInfo", "potentialAction"],
    recommended: ["inLanguage"]
  }

  // Removed by Google — deliberately NOT validated (adding them would be wrong):
  //   WebSite / sitelinks search box (Nov 2024), HowTo (2023),
  //   Estimated salary / Occupation, Learning video, Vehicle listing,
  //   Special announcement (all Sept 2025), Practice problems / Quiz (Jan 2026).
};

/* Types that should be validated with another type's rules. */
window.SCHEMA_ALIASES = {
  NewsArticle: "Article",
  BlogPosting: "Article",
  TechArticle: "Article",
  ScholarlyArticle: "Article",
  Store: "LocalBusiness",
  Restaurant: "LocalBusiness",
  ProfessionalService: "LocalBusiness",
  Corporation: "Organization",
  NGO: "Organization",
  EducationalOrganization: "Organization",
  MobileApplication: "SoftwareApplication",
  WebApplication: "SoftwareApplication",
  Answer: null
};
