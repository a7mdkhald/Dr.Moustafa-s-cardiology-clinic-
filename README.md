# Dr. Moustafa's cardiology clinic

| Part | Folder | Status |
|---|---|---|
| **Clinic web app** (doctor + reception, Arabic/English) | root (`index.html`, `js/`, `css/`) | Phase 2 — ready |
| **Clinic API** (patients, visits, prescriptions, card images) | [`api/`](api/README.md) | Phase 1 — live on Cloudflare |
| **Rx Reader** (handwritten card → text with Gemini) | [`rx-reader/`](rx-reader/) | Parked; will be reused to import old cards |

## Clinic web app

Live at `https://a7mdkhald.github.io/Dr.Moustafa-s-cardiology-clinic-/` (GitHub Pages, branch `main`, root).

- **First run:** the app opens a one-time setup screen. Enter the `SETUP_TOKEN` secret and create the doctor's account. Then go to **Staff** to add the assistant's account.
- **Settings to edit** are in [`js/config.js`](js/config.js): `API_URL` (the clinic API address) and the clinic letterhead used on printed prescriptions (doctor name, title, address, phone).
- **Assistant:** registers patients (name, phones, age, one free-text **diagnosis** box, confirmed registration date), books appointments for any day, checks patients in (waiting) and out (done), books the follow-ups the doctor requested, uploads old card images. No clinical notes.
- **Doctor:** sees today's waiting patients and starts their visits; patient file (diagnosis, problem list, current medications, BP trend, investigations with echo/lab images, card images); visits with **Copy last prescription** and a requested follow-up date; prints prescriptions (A5/A4); manages staff accounts.
- **Passwords:** everyone changes only their own (**Account**). To lock someone out, the doctor deactivates their account.
- **Keyboard:** `/` jumps to search, `Enter` opens the first result, `Ctrl+S` saves a visit.

Patient data is never stored in this repository. It lives only in the Cloudflare D1 database and R2 bucket behind the login.

---

# Rx Reader

Turn a photo of a handwritten patient follow-up card into structured, **human-reviewed** text.

- **📷 Camera tab:** take a photo (in-page camera, the phone camera app, or the gallery), rotate if needed, and send it to the AI.
- **✍️ Review tab:** the photo sits next to an editable form (patient, visits, BP, drugs, doses). Uncertain fields are highlighted in yellow, drug names are checked against a dictionary ("Did you mean Lanoxin?"), and nothing is final until a person taps **Approve**.
- **⚙️ Settings tab:** your Gemini API key, the model and fallback models, an **API traffic** log (latency, tokens, 503/429 counts), the drug dictionary, and backup/restore.

**Busy servers (503):** each request is retried twice with backoff, then the app switches automatically to another Flash model available to your key (or to the fallback models you list in Settings). Every attempt is shown in Settings → API traffic.

It is a **static website**: plain HTML, CSS and JS with no build step and no server. It runs straight from GitHub Pages. The browser calls Google's Gemini API directly with your own free key.

```
Phone browser ──► GitHub Pages (this repo: HTML/JS only)
      │
      └──► Gemini API (your key) ──► JSON result ──► Review form ──► saved in the browser (IndexedDB)
```

## Deploy on GitHub Pages (about 2 minutes)

1. Push this folder to a GitHub repo (for example `rx-ocr`).
2. In the repo, open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, then **main** / **(root)**, then **Save**.
4. After a minute the site is live at `https://<your-username>.github.io/rx-ocr/`.

GitHub Pages serves over HTTPS, which the browser camera requires.

## API key: stored in GitHub Secrets, served by a proxy

The site is public and static, so the Gemini key can't live in the site's code. A browser would expose it to every visitor. Instead:

```
Phone ──► GitHub Pages site ──► Cloudflare Worker (worker/) ──► Gemini API
                                  holds GEMINI_API_KEY as an encrypted secret,
                                  copied there from GitHub Secrets by an Action
```

New devices need nothing: open the site and it works. If you set a clinic password, enter it once per device.

### One-time setup

1. **Cloudflare (free):** sign up at <https://dash.cloudflare.com>. Open **Workers & Pages** once so your `*.workers.dev` subdomain is created.
   - **Account ID:** shown on the Workers & Pages overview page (right side).
   - **API token:** My Profile → API Tokens → Create Token → template **Edit Cloudflare Workers**.
2. **Gemini key (free):** <https://aistudio.google.com/apikey>
3. **GitHub:** repo → **Settings → Secrets and variables → Actions → New repository secret**, and add:

   | Secret | Value |
   |---|---|
   | `CLOUDFLARE_API_TOKEN` | the token from step 1 |
   | `CLOUDFLARE_ACCOUNT_ID` | the account ID from step 1 |
   | `GEMINI_API_KEY` | the key from step 2 |
   | `APP_PASSWORD` | *(recommended)* a clinic password. Without it, anyone who finds the proxy URL can use your quota |

4. **Actions → Deploy API proxy → Run workflow.** The log prints the Worker URL, for example `https://rx-reader-proxy.<you>.workers.dev`.
5. Put that URL in `js/config.js` (`PROXY_URL = '…'`) and commit. The URL is not secret.

To change the key or password later, update the GitHub secret and run the workflow again.

If you move the site to another address, add it to `ALLOWED_ORIGINS` in `worker/wrangler.toml`.

You can still paste your own key under **Settings → Use my own Gemini key instead**. That overrides the proxy on that device only.

## ⚠️ Privacy and safety

- **Free tier = Google may use your data.** On the free (unpaid) tier, Google can use prompts and images to improve its products, and human reviewers may read them. Fine for testing; before real patient use, link the key's Google Cloud project to billing (paid tier), where inputs are not used for training.
- **Never commit patient photos or exported records to this repo.** Git history keeps files forever. Records live only in the browser (IndexedDB). Use **Settings → Export all** for backups and store the file somewhere secure.
- **Human review is mandatory.** Handwriting AI makes mistakes, especially on rare brand names and doses. Every drug and dose must be checked against the photo before the record is used for anything.

## How it works

| File | What it does |
|---|---|
| `index.html` | The three tabs and the form templates |
| `js/camera.js` | Camera capture, upload, rotation and the black-out (redaction) canvas. Redactions are burned into the pixels before upload |
| `js/gemini.js` | The prompt and the JSON response schema sent to Gemini; model listing |
| `js/review.js` | The review form, uncertainty highlighting, drug suggestions, and CSV/text export |
| `js/drugs.js` | The starter drug dictionary and fuzzy matching (Levenshtein) |
| `js/store.js` | IndexedDB records and localStorage settings |
| `js/config.js` | Public config: the proxy URL (no secrets) |
| `worker/` | Cloudflare Worker that holds the Gemini key and forwards only the two endpoints the app needs |
| `.github/workflows/deploy-proxy.yml` | Deploys the Worker and copies the key from GitHub Secrets |

The AI is asked to mark doubtful words with `[?]`, unreadable ones with `[illegible]`, and to flag doubtful drugs with `uncertain: true`. The Review tab highlights all of these until a human edits or confirms them. Every approved drug name is added to the dictionary, so suggestions and AI hints improve with use.

## Run locally

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

`localhost` counts as a secure origin, so the camera works there too.
