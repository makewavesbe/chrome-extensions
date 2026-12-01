// HubSpot names itself in response headers. The portal id is only ever used
// after it is proven to be digits, because it ends up in a link.
function hubspotInfo(hop) {
  const header = (name) =>
    (hop.responseHeaders || []).find((h) => h.name.toLowerCase() === name)?.value || "";
  const portalId = header("x-hs-portal-id").trim();
  if (!/^\d{1,12}$/.test(portalId)) return null;
  const mapping = header("x-hs-mapping-id").trim();
  let meta = {};
  try {
    meta = JSON.parse(header("x-hs-cfworker-meta")) || {};
  } catch {
    meta = {};
  }
  let label = "HubSpot";
  if (meta.resolver === "HttpsRedirectResolver") label = "HubSpot · forced HTTPS";
  else if (meta.contentType === "url-mapping" || /^\d+$/.test(mapping)) {
    label = "HubSpot · redirect rule";
  } else if (hop.statusCode >= 300 && hop.statusCode < 400) label = "HubSpot · redirect";
  else if (hop.statusCode >= 200 && hop.statusCode < 300) label = "HubSpot · page";
  return {
    portalId,
    label,
    mappingId: /^\d{1,20}$/.test(mapping) ? mapping : ""
  };
}
