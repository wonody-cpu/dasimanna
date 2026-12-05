export function configuredRescueUrl() {
  const hostname = process.env.VERCEL_ENV === "preview" ? process.env.VERCEL_URL :
    process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  return process.env.RESCUE_PUBLIC_URL?.trim() || process.env.RENDER_EXTERNAL_URL?.trim() ||
    (hostname && `https://${hostname}`);
}

export function isRescueOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") return false;
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;

  try {
    const configured = configuredRescueUrl();
    if (configured) return origin === new URL(configured).origin;

    const local = new URL(request.url);
    if (origin === local.origin) return true;

    // The development server may construct its internal URL with localhost
    // even though the browser connects to 127.0.0.1.
    const browser = new URL(origin);
    const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);
    return browser.origin === origin &&
      loopback.has(local.hostname) && loopback.has(browser.hostname) &&
      browser.protocol === local.protocol && browser.port === local.port &&
      request.headers.get("host") === browser.host;
  } catch {
    return false;
  }
}
