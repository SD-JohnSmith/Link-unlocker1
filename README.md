# Link Unlocker

A small Vietnamese-first web tool for:
- Resolving ordinary HTTP/HTTPS redirects.
- Finding clearly labeled creator keys in public pages that the creator permits users to access.

## Safety and scope

This project does **not** bypass CAPTCHA, mandatory advertising steps, authentication, payment, paywalls, access controls, or other protection mechanisms. It does not retrieve private or paid-only codes. Use only public sources or sources the creator has explicitly permitted.

The resolver follows ordinary HTTP redirects only. It applies URL checks, a redirect limit, a request timeout, and an approximate Cloudflare Rate Limiting binding. It is not a promise of compatibility with every short-link platform.

## Security notes and limitations

- Literal IP addresses, local/special hostnames, credentials in URLs, and non-standard ports are rejected.
- Each redirect target is validated before the next request.
- Request JSON and downloaded source content are size-limited and streamed.
- Rate limiting is approximate and enforced independently in Cloudflare locations. It is an abuse-reduction control, not a strict global quota.
- Standard Worker fetch does not provide this application with DNS pinning or a complete way to verify every resolved destination IP. DNS rebinding / SSRF risk is therefore reduced but **not eliminated**. Do not treat this public URL-fetching Worker as a fully isolated production fetch service.
- CORS is a browser-origin control, not API authentication. Non-browser clients may still call the public endpoint.
- Monitoring logs request IDs, route, status, and duration. It intentionally avoids logging submitted URLs or source-page content.
- Creator Key only scans returned static HTML/plain text. It does not execute page JavaScript or access private/dynamic content.

## Structure

- `index.html`, `style.css`, `script.js`: static frontend for GitHub Pages.
- `backend/worker.js`: Cloudflare Worker API.
- `backend/wrangler.toml`: Worker deployment configuration.

## Deploy frontend

In GitHub, open **Settings → Pages**. Choose **Deploy from a branch**, branch **main**, folder **/(root)**, then Save. The site URL should be:

`https://sd-johnsmith.github.io/Link-unlocker1/`

## Deploy backend

Create a separate Cloudflare Worker named `link-unlocker-api`; do not overwrite any existing Worker used by another project. Deploy the contents of `backend/worker.js` with the bindings in `backend/wrangler.toml`.

The Rate Limiting binding is named `LINK_UNLOCKER_LIMITER` and applies an approximate limit of 30 requests per minute per client IP and API route. Observability logs and traces are enabled; review account usage and sampling before high-volume operation.

Once deployed, paste the Worker `workers.dev` URL into the frontend's **Kết nối máy chủ** section.

No API keys or secrets are required for this version.
