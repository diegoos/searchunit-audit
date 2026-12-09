const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const TRACKING_PARAM = /^(utm_.*|gclid|fbclid)$/i;

function compareCodePoints(a, b) {
  if (a === b) return 0;

  return a < b ? -1 : 1;
}

// The CLI pageKey (cli-facts.md): lowercase host, no leading www, non-default port, no trailing
// slash except on root, tracking parameters dropped, other parameters sorted. A scheme-less value
// is read as https.
export function pageKey(value) {
  const text = String(value);

  try {
    const url = new URL(HAS_SCHEME.test(text) ? text : `https://${text}`);
    const host = url.host.toLowerCase().replace(/^www\./, '');
    const path = url.pathname.replace(/\/$/, '') || '/';
    const params = [...url.searchParams.entries()]
      .filter(([name]) => !TRACKING_PARAM.test(name))
      .toSorted((a, b) => compareCodePoints(a[0], b[0]) || compareCodePoints(a[1], b[1]));

    if (params.length === 0) return `${host}${path}`;

    const query = params
      .map(([key, val]) => `${encodeURIComponent(key)}=${encodeURIComponent(val)}`)
      .join('&');

    return `${host}${path}?${query}`;
  } catch {
    return text;
  }
}
