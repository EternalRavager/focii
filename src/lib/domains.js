// Turning URLs and user input into hostnames, and matching hostnames to rules.

const LABEL = /^[a-z0-9_]([a-z0-9_-]*[a-z0-9_])?$/;

function cleanHost(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  const bare = host.replace(/^www\./, '');
  // Keep "www.com" intact instead of reducing it to "com".
  return bare.includes('.') ? bare : host;
}

/** Hostname of a web page ("https://www.a.com/x" -> "a.com"), or null if it is not http(s). */
export function hostFromUrl(url) {
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol !== 'http:' && protocol !== 'https:') return null;
    return hostname ? cleanHost(hostname) : null;
  } catch {
    return null;
  }
}

/** Clean up something a person typed ("*.Example.com/path" -> "example.com"), or null if invalid. */
export function normalizeDomain(input) {
  if (typeof input !== 'string') return null;
  const text = input.trim().replace(/^(\*\.)+/, '');
  if (!text || /\s/.test(text)) return null;
  const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`;
  const host = hostFromUrl(url);
  if (!host || host.length > 253) return null;
  if (host.startsWith('[')) return host; // IPv6; already validated by URL
  return host.split('.').every((label) => LABEL.test(label)) ? host : null;
}

/** True if host is the rule's domain or one of its subdomains. */
export function matchesDomain(host, rule) {
  if (host === rule) return true;
  // A single-label rule such as "localhost" or "com" only ever matches itself.
  return rule.includes('.') && host.endsWith(`.${rule}`);
}

export function matchesAny(host, rules) {
  return rules.some((rule) => matchesDomain(host, rule));
}
