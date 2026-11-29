# Link Unlocker

A small Vietnamese-first web tool for:
- Resolving ordinary HTTP/HTTPS redirects.
- Finding clearly labeled creator keys in public pages that the creator permits users to access.

## Safety and scope

This project does **not** bypass CAPTCHA, mandatory advertising steps, authentication, payment, paywalls, access controls, or other protection mechanisms. It does not retrieve private or paid-only codes. Use only public sources or sources the creator has explicitly permitted.

The resolver follows ordinary HTTP redirects only. It applies URL checks and a redirect limit. It is not a promise of compatibility with every short-link platform.

## Structure

- `index.html`, `style.css`, `script.js`: static frontend for GitHub Pages.
- `backend/worker.js`: Cloudflare Worker API.
- `backend/wrangler.toml`: Worker deployment configuration.

## Deploy frontend

In GitHub, open **Settings → Pages**. Choose **Deploy from a branch**, branch **main**, folder **/(root)**, then Save. The site URL should be:

`https://sd-johnsmith.github.io/Link-unlocker1/`

## Deploy backend

Create a separate Cloudflare Worker named `link-unlocker-api`; do not overwrite any existing Worker used by another project. Deploy the contents of `backend/worker.js` as the Worker script. Once deployed, paste its `workers.dev` URL into the frontend's **Kết nối máy chủ** section.

No API keys or secrets are required for this initial version.
