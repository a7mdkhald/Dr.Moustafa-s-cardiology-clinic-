// Public configuration — safe to commit (contains NO secrets).
// PROXY_URL: address of the Cloudflare Worker deployed by .github/workflows/deploy-proxy.yml,
// e.g. 'https://rx-reader-proxy.your-name.workers.dev'. The Gemini key itself lives only in
// GitHub Secrets → Cloudflare Worker secrets, never in this repo or in the browser.
export const PROXY_URL = '';
