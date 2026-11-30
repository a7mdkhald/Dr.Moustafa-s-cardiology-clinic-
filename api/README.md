# Clinic API (Phase 1)

The backend for Dr. Moustafa's clinic system: a Cloudflare Worker with **D1** (SQL database for records) and **R2** (storage for card images and reports).

```
Browser (doctor / reception)  ──HTTPS + login token──►  Worker "clinic-api"
                                                           ├── D1 "clinic-db"      patients, visits, prescriptions…
                                                           └── R2 "clinic-files"   images & PDFs (private)
```

GitHub only holds the **code and schema** (`migrations/*.sql`). Patient data lives only in Cloudflare.

## One-time setup

1. **Cloudflare account** (free). In the dashboard, open **R2 Object Storage** once and enable it. Cloudflare may ask for a payment method even though usage stays free.
2. **API token:** My Profile → API Tokens → Create Token → template **Edit Cloudflare Workers**, then add these permissions:
   - Account → **D1** → Edit
   - Account → **Workers R2 Storage** → Edit
3. **GitHub repo → Settings → Secrets and variables → Actions**, and add:

   | Secret | Value |
   |---|---|
   | `CLOUDFLARE_API_TOKEN` | the token from step 2 |
   | `CLOUDFLARE_ACCOUNT_ID` | Workers & Pages overview page (right side) |
   | `SETUP_TOKEN` | any long random text. It's used once to create the first doctor account |

4. **Actions → Deploy clinic API → Run workflow.** The first run creates the database and bucket, applies the schema, and deploys. The run summary shows the API URL (`https://clinic-api.<you>.workers.dev`).
5. **Create the doctor account** (once). The app will have a setup screen for this; until then, run:
   ```bash
   curl -X POST https://clinic-api.<you>.workers.dev/api/setup \
     -H "Content-Type: application/json" -H "X-Setup-Token: <SETUP_TOKEN>" \
     -d '{"username":"dr.moustafa","name":"Dr. Moustafa","password":"<at least 8 chars>"}'
   ```
   After the first account exists, `/api/setup` is permanently disabled. The doctor then creates the reception account from the app.

Every push that changes `api/` redeploys automatically. New files in `api/migrations/` are applied in order, and already-applied ones are skipped.

## Roles

Role names in the database: `doctor` and `reception` (shown in the app as **Doctor** and **Assistant**).

| | Doctor | Assistant |
|---|---|---|
| Register new patients | ✗ | ✓ |
| Search / edit patients, edit file numbers | ✓ | ✓ |
| Book appointments, check patients in, cancel | ✗ | ✓ |
| Mark a patient done (or back to waiting) | ✓ | ✓ |
| Upload & view card images | ✓ | ✓ |
| Visits, prescriptions, problems, investigations | ✓ | ✗ |
| Delete patients / files, manage staff, stats, audit history | ✓ | ✗ |
| Change a password | own only | own only |

## Endpoints

All endpoints except `health`, `setup` and `login` need `Authorization: Bearer <token>`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Is the API up? |
| GET/POST | `/api/setup` | First doctor account (needs `X-Setup-Token`) |
| POST | `/api/auth/login` · `/api/auth/logout` · `/api/auth/password` | Sessions (14 days) and password change |
| GET | `/api/auth/me` | Current user |
| GET/POST/PATCH | `/api/users[/:id]` | Staff accounts (doctor) |
| GET | `/api/patients?q=` | Search by name (Arabic-aware), file number or phone. No `q` returns recent patients |
| POST | `/api/patients` | Register: `full_name`, `phone`, `sex` (M/F), `age` *or* `birth_date`, `allergies`, `file_no` (optional). Returns 409 `possible_duplicate` if the phone exists; resend with `"force": true` to register anyway |
| GET/PATCH/DELETE | `/api/patients/:id` | Patient file (+ problems and current meds for the doctor), edit, soft delete |
| POST · PATCH | `/api/patients/:id/problems` · `/api/problems/:id` | Problem list |
| GET/POST | `/api/patients/:id/visits` | Visit timeline / add a visit with `rx_items[]` and `investigations[]` |
| GET | `/api/patients/:id/last-prescription` | For **Copy last prescription** (stopped drugs excluded) |
| GET/PATCH/DELETE | `/api/visits/:id` | One visit. Sending `rx_items` replaces the prescription |
| GET | `/api/visits?date=YYYY-MM-DD[&by=next_visit]` | Day list: visits on a date, or patients due back |
| GET/POST · PATCH/DELETE | `/api/patients/:id/investigations` · `/api/investigations/:id` | Labs / echo / ECG |
| GET | `/api/appointments?date=YYYY-MM-DD&since=<local midnight ISO>` | Day list with counts; includes patients still waiting from the previous evening (`carried_over`) and those finished after midnight |
| POST | `/api/appointments` | Add a patient to a day's list (`patient_id`, `date`, `status`: scheduled / arrived / done) |
| PATCH | `/api/appointments/:id` | Change status (scheduled → arrived → done, or cancelled), note, or date |
| GET | `/api/patients/:id/appointments?from=` | A patient's upcoming appointments |
| GET/POST | `/api/drugs[?q=]` | Drug catalog / autocomplete |
| GET/POST | `/api/patients/:id/attachments` | List / upload (raw body; `?kind=old_card&page=1&caption=`, or `?investigation_id=` for an echo/lab image) |
| GET | `/api/attachments/:id/file` | Download the image |
| PATCH/DELETE | `/api/attachments/:id` | Caption, page, OCR result / soft delete |
| GET | `/api/stats` | Counts + storage used vs free limits |
| GET | `/api/audit?entity=patient&id=` | Change history of a record |

## Develop and test locally

```bash
cd api
echo 'SETUP_TOKEN=setup-secret-123' > .dev.vars
npx wrangler d1 migrations apply clinic-db --local   # local SQLite copy, no Cloudflare account needed
npx wrangler dev --port 8788
python3 test/test_api.py                             # 81 end-to-end checks; needs a fresh local DB
```

## Today's list (appointments)

- The **assistant books** appointments: any patient, any date, optionally "here now" (arrived).
- The doctor's **requested follow-up** (`next_visit` on a visit) does not book anything. It appears on that day's list as "requested by the doctor", and the assistant books it with one click (`requested` in `GET /api/appointments`).
- Saving a visit marks the patient **done**: the appointment the visit was started from (`appointment_id`), else the patient's open appointment that day or one still waiting from the evening before (late clinics past midnight), else a walk-in row is added.
- The assistant moves patients through expected → waiting → done, and can undo or cancel. The doctor can only mark done, or back to waiting.

## Changing the schema

Never edit an applied migration. Add a new file, e.g. `migrations/0003_add_appointments.sql`, and push. The workflow applies it.
