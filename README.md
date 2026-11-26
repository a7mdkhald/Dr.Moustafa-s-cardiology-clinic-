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

## Get a free Gemini API key

1. Go to <https://aistudio.google.com/apikey> and create a key. No credit card is needed for the free tier.
2. Open the site, go to **Settings**, paste the key, and tap **Test key**.
3. Optionally tap **Load models** to pick a different model. The default is `gemini-flash-latest`, which always points to Google's newest Flash model.

The key is saved only in that browser's local storage. It is **never** committed to the repo. Untick "Remember key on this device" on shared computers.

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

The AI is asked to mark doubtful words with `[?]`, unreadable ones with `[illegible]`, and to flag doubtful drugs with `uncertain: true`. The Review tab highlights all of these until a human edits or confirms them. Every approved drug name is added to the dictionary, so suggestions and AI hints improve with use.

## Run locally

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

`localhost` counts as a secure origin, so the camera works there too.
