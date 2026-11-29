# Link Unlocker

A Vietnamese-first web tool for:
- Resolving ordinary HTTP/HTTPS redirects.
- Finding clearly labeled creator keys/codes in public static HTML or plain text that the creator permits users to access.
- Showing the detected label, a short text context, and a heuristic match-confidence label.

## Version 1.2

### Creator Key improvements
- Recognizes labels such as `KEY`, `CODE`, `CREATOR KEY`, `ACCESS CODE`, `PASSWORD`, `PASSCODE`, `VOUCHER CODE`, `COUPON CODE`, and common Vietnamese labels such as `Mã`, `Mã truy cập`, and `Mã mở khóa`.
- Supports common separators (colon, equals, dash), short phrases such as "Access code is ...", and a label followed by a value on the next line.
- Decodes common named and numeric HTML entities before scanning visible static text.
- Returns backward-compatible `keys` plus richer `matches` containing the detected value, label, context excerpt, and heuristic confidence.
- Frontend displays context, supports copying detected codes and destination URLs, and shows the request ID.

**Confidence is heuristic, not proof that a code is valid.** The tool only identifies text that resembles a code next to a recognizable label. Users should verify it against the creator's own instructions.

## Safety and scope

This project does **not** bypass CAPTCHA, mandatory advertising steps, authentication, payment, paywalls, access controls, or other protection mechanisms. It does not retrieve private or paid-only codes. Use only public sources or sources the creator has explicitly permitted.

The resolver follows ordinary HTTP redirects only. It applies URL checks, a redirect limit, a request timeout, and an approximate Cloudflare Rate Limiting binding. It is not a promise of compatibility with every short-link platform.

Creator Key reads only returned static HTML/plain text. It does not execute JavaScript, access private/dynamic content, or follow source redirects automatically.

## Security notes and limitations

- Literal IP addresses, local/special hostnames, credentials in URLs, and non-standard ports are rejected.
- Each redirect target is validated before the next fetch.
- Request JSON and downloaded source content are size-limited and streamed.
- Rate limiting is approximate and enforced independently in Cloudflare locations. It is an abuse-reduction control, not a strict global quota.
- Standard Worker fetch does not provide this application with DNS pinning or a complete way to verify every resolved destination IP. DNS rebinding / SSRF risk is therefore reduced but **not eliminated**. Do not treat this public URL-fetching Worker as a fully isolated production fetch service.
- CORS is a browser-origin control, not API authentication. Non-browser clients may still call the public endpoint.
- Monitoring logs request IDs, route, status, and duration. It intentionally avoids logging submitted URLs or source-page content.
- Match-confidence labels are heuristic and must not be interpreted as validation of a code.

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

## Manual smoke tests

- Existing demo page `test/creator-key-demo.html` should still return `DEMO2026`.
- New fixture `test/creator-key-v12-demo.html` should return `DEMO2026`, `OPEN-2026`, `LINE2026`, and `VNM2026`; values inside script/style blocks must not appear.
- A public page with `Access code: OPEN-2026` should return the value, label, context, and confidence.
- A label on one line followed by a code on the next line should be detected.
- Text inside script/style blocks should not be scanned.
- Resolver behavior, URL validation, redirect limit, rate limiting, and CORS should remain unchanged.


## Version 1.3 – Link4m compatibility

- The Link Resolver recognizes `link4m.net` and its subdomains.
- If the ordinary public redirect ends on a non-Link4m destination, the response labels it as a publicly resolved redirect. This does not mean an access code has been obtained.
- If the URL remains on Link4m, the frontend explains that the user may need to complete the site's official steps manually.
- Link4m guidance is informational. The tool does not automate or bypass mandatory advertising, CAPTCHA, authentication, payment, tasks, or other access conditions.
- Existing `/api/resolve` and `/api/key` behavior remains backward-compatible; the resolver adds an optional `platform` object for recognized Link4m URLs.


## Version 1.4 – Link4m Flow Analyzer

- Adds `POST /api/analyze` to inspect one user-supplied public HTML/text page at a time.
- Extracts up to 30 unique HTTP/HTTPS anchor links, visible button labels, simple timer expressions, heuristic flow signals (CAPTCHA, ad/task, login/access, scroll instructions), page title, text preview, and clearly labeled public code candidates.
- The frontend displays the analysis and lets the user open/copy discovered public links, then submit a next page manually for analysis.
- This is static HTML analysis only. It does not execute third-party JavaScript, run browser interactions, simulate scrolling, wait through or defeat timers, click mandatory ads/tasks, solve CAPTCHA, authenticate, or bypass access controls.
- Timer and page-signal detection are heuristic text matches, not proof of the site's actual state or a guarantee that a code is obtainable.
- The analyzer reuses the existing URL validation, content type checks, 800 KB page cap, 10-second timeout, request-size cap, CORS policy, rate limiter, and request logging. Source redirects are not followed automatically.

## Version 1.5 – Link4m path compatibility and code-noise filtering

- The analyzer recognizes Link4m by hostname, not by a fixed `/go/<id>` path. Different path suffixes under `link4m.net` and its subdomains can be submitted independently, provided the supplied URL returns public HTML/text without a blocked source redirect.
- The analyzer response identifies Link4m pages and reports the submitted path for clarity.
- Creator-code extraction now requires an explicit visible label boundary, preventing false matches inside words such as `zipcode`.
- Filters common numeric noise such as years and long numeric values next to generic `Code` labels, while allowing numeric values next to specific labels such as `Creator Key` or `Access Code`.
- Results include a short extraction-method note and confidence remains heuristic. No code is validated as working.
- No JavaScript execution, timer automation, CAPTCHA solving, mandatory-ad/task completion, authentication, or access-control bypass is added.


## Version 1.6 – Link4m code-input page classification

- Expands Link4m hostname recognition beyond `link4m.net` to the `link4m.<suffix>` domain family, including common multi-part suffixes and subdomains, while avoiding lookalike hosts that merely contain the text `link4m`.
- Classifies recognized Link4m pages as **code-input pages** (pages where a user enters a code), based on the user's confirmed workflow for this project. They are not labeled as code-source pages.
- Marks discovered links on recognized Link4m domains as code-input destinations in the frontend.
- This is a domain-based workflow classification, not proof that every page is currently reachable or that a code can be retrieved. Non-Link4m pages remain unclassified unless their public content provides other evidence.
- Static HTML analysis and all existing security limits remain unchanged. No CAPTCHA, timer, mandatory-ad, login, or access-control bypass is added.


## Version 1.7 – Link4m page-role classification

- Separates recognition of a Link4m hostname from classification of a page's role.
- A page is labeled as a likely code-input page only when its public path resembles a Link4m `/go/<id>` page or its static HTML/text contains relevant code-entry form fields or prompts.
- Homepage, authentication, payout, contact, about, privacy, terms, FAQ, and help paths are not classified as code-input pages.
- Discovered links to Link4m utility pages are labeled as Link4m platform pages with unknown role, not as code-input destinations.
- Classification is heuristic and does not establish that a page requires a code or that any code is valid.
- Existing static-only analysis, URL validation, size/time limits, rate limiting, CORS, logging, and access-control boundaries remain unchanged.


## Version 1.8 – Separate source-page and destination-link roles

- The analyzer explicitly labels the submitted page as the **source page** and keeps its classification separate from all discovered destination links.
- Each discovered link receives its own destination role: likely code-input destination, recognized Link4m destination with unknown role, or ordinary destination link.
- A destination link's Link4m role is never copied onto the source page.
- When static text suggests CAPTCHA, advertising/task, login/access, or scrolling steps, the response provides informational guidance for the user to continue only on the official page and then submit the next URL manually.
- Signal detection remains heuristic. This version does not solve CAPTCHA, automate mandatory ads/tasks, log in, make payments, or bypass access controls.
- Existing URL validation, content limits, timeouts, rate limiting, CORS, observability, and endpoints are preserved.
