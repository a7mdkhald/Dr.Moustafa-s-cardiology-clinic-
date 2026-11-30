# End-to-end API test. Run against a FRESH local database:
#   cd api && npx wrangler d1 migrations apply clinic-db --local && npx wrangler dev --port 8788
#   python3 test/test_api.py
import json, urllib.request, urllib.error, urllib.parse, os
BASE = os.environ.get("API_BASE", "http://127.0.0.1:8788")
ORIGIN = "http://localhost:8000"
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
results = []

def call(method, path, body=None, token=None, headers=None, raw=None, ctype=None, origin=ORIGIN):
    h = {"Origin": origin} if origin else {}
    if token: h["Authorization"] = f"Bearer {token}"
    data = None
    if raw is not None:
        data = raw; h["Content-Type"] = ctype
    elif body is not None:
        data = json.dumps(body).encode(); h["Content-Type"] = "application/json"
    h.update(headers or {})
    req = urllib.request.Request(BASE + path, data=data, method=method, headers=h)
    try:
        with opener.open(req) as r:
            b = r.read(); ct = r.headers.get("Content-Type", "")
            return r.status, (json.loads(b) if "json" in ct else b), dict(r.headers)
    except urllib.error.HTTPError as e:
        b = e.read()
        try: b = json.loads(b)
        except Exception: pass
        return e.code, b, dict(e.headers)

def check(name, cond, info=""):
    results.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  -> {info}"))

s, b, _ = call("GET", "/api/setup"); check("setup needed on empty db", s == 200 and b["needs_setup"], b)
s, b, _ = call("POST", "/api/setup", {"username": "dr.moustafa", "name": "Dr. Moustafa", "password": "Heart2026!"}, headers={"X-Setup-Token": "wrong"})
check("setup rejects wrong token", s == 403, b)
s, b, _ = call("POST", "/api/setup", {"username": "dr.moustafa", "name": "Dr. Moustafa", "password": "Heart2026!"}, headers={"X-Setup-Token": os.environ.get("SETUP_TOKEN", "setup-secret-123")})
check("setup creates first doctor", s == 201 and b["user"]["role"] == "doctor" and b["token"], b)
s, b, _ = call("POST", "/api/setup", {"username": "x2", "name": "X", "password": "Heart2026!"}, headers={"X-Setup-Token": os.environ.get("SETUP_TOKEN", "setup-secret-123")})
check("setup cannot run twice", s == 409, b)

s, b, _ = call("POST", "/api/auth/login", {"username": "dr.moustafa", "password": "nope"}); check("wrong password 401", s == 401, b)
s, b, _ = call("POST", "/api/auth/login", {"username": "DR.MOUSTAFA", "password": "Heart2026!"}); check("login (case-insensitive username)", s == 200, b)
DOC = b["token"]
s, b, _ = call("GET", "/api/patients"); check("no token -> 401", s == 401, b)

s, b, _ = call("POST", "/api/users", {"username": "reception", "name": "Mona", "role": "reception", "password": "short"}, DOC)
check("weak password rejected", s == 400, b)
s, b, _ = call("POST", "/api/users", {"username": "reception", "name": "Mona", "role": "reception", "password": "Front-desk-1"}, DOC)
check("doctor creates reception user", s == 201, b); REC_ID = b["user"]["id"]
s, b, _ = call("POST", "/api/auth/login", {"username": "reception", "password": "Front-desk-1"}); REC = b["token"]
s, b, _ = call("GET", "/api/users", token=REC); check("reception cannot list users", s == 403, b)

# --- patients
s, b, _ = call("POST", "/api/patients", {"full_name": "Doctor Made"}, DOC); check("doctor cannot register patients (assistant does)", s == 403, b)
s, b, _ = call("POST", "/api/patients", {"full_name": "أحمد محمد السيد", "age": "٨٥", "sex": "M", "phone": "٠١٢٣٤٥٦٧٨٩٠", "allergies": "Penicillin"}, REC)
check("reception registers patient (Arabic digits)", s == 201 and b["patient"]["file_no"] == 1 and b["patient"]["phone"] == "01234567890" and b["patient"]["age"] == 85 and b["patient"]["birth_date_estimated"], b)
P1 = b["patient"]["id"]
s, b, _ = call("POST", "/api/patients", {"full_name": "Ahmed Copy", "phone": "01234567890"}, REC)
check("duplicate phone warns", s == 409 and b["error"]["code"] == "possible_duplicate" and b["error"]["existing"]["file_no"] == 1, b)
s, b, _ = call("POST", "/api/patients", {"full_name": "فاطمة علي", "phone": "01234567890", "force": True, "sex": "F", "birth_date": "1960-05-02"}, REC)
check("force registers anyway, next file no", s == 201 and b["patient"]["file_no"] == 2, b); P2 = b["patient"]["id"]
s, b, _ = call("POST", "/api/patients", {"full_name": "Mohamed Hassan", "file_no": 1}, REC)
check("taken file number rejected", s == 409 and b["error"]["code"] == "file_no_taken", b)

s, b, _ = call("GET", "/api/patients?q=" + urllib.parse.quote("احمد"), token=REC)
check("search without hamza finds أحمد", s == 200 and any(p["id"] == P1 for p in b["patients"]), b)
s, b, _ = call("GET", "/api/patients?q=" + urllib.parse.quote("فاطمه"), token=REC)
check("search ه finds ة", any(p["id"] == P2 for p in b["patients"]), b)
s, b, _ = call("GET", "/api/patients?q=" + urllib.parse.quote("السيد احمد"), token=REC)
check("multi-word search any order", any(p["id"] == P1 for p in b["patients"]), b)
s, b, _ = call("GET", "/api/patients?q=2", token=REC); check("search by file number puts exact first", b["patients"][0]["file_no"] == 2, b)
s, b, _ = call("GET", "/api/patients?q=" + urllib.parse.quote("٣٤٥٦"), token=REC); check("search phone fragment in Arabic digits", len(b["patients"]) == 2, b)

s, b, _ = call("PATCH", f"/api/patients/{P1}", {"file_no": 2}, REC); check("edit file no to a taken one -> 409", s == 409, b)
s, b, _ = call("PATCH", f"/api/patients/{P1}", {"file_no": 1042, "phone2": "0100 111 2222"}, REC)
check("reception edits file number + phone2", s == 200 and b["patient"]["file_no"] == 1042 and b["patient"]["phone2"] == "01001112222", b)
s, b, _ = call("POST", "/api/patients", {"full_name": "New Person", "diagnosis": "HTN, DM\nAF on warfarin", "registered_on": "2020-01-15"}, REC)
check("auto file no continues after max", b["patient"]["file_no"] == 1043, b)
check("diagnosis + confirmed registration date saved", b["patient"]["diagnosis"].startswith("HTN") and b["patient"]["registered_on"] == "2020-01-15", b)
s, b, _ = call("GET", f"/api/patients/{b['patient']['id']}", token=DOC); check("patient file says who registered it", b["patient"]["created_by_name"] == "Mona", b)

# --- visits
visit = {"visit_date": "2026-11-29", "bp_sys": 120, "bp_dia": 70, "pulse": "٧٨", "complaint": "Dyspnea", "assessment": "AF, MR, AR",
         "next_visit": "2026-12-13",
         "rx_items": [{"drug_name": "lanoxin", "dose": "0.25", "frequency": "½x1", "status": "continued"},
                      {"drug_name": "Tritace", "dose": "1.25", "frequency": "1x1"},
                      {"drug_name": "Spectone", "dose": "25", "frequency": "1x2"},
                      {"drug_name": "Concor", "dose": "2.5", "frequency": "1x1", "status": "stopped"}],
         "investigations": [{"type": "echo", "name": "Echo", "result": "Bi-atrial dilatation, EF 50%"}, {"name": "Hb", "result": "11.4", "unit": "g/dL"}]}
s, b, _ = call("POST", f"/api/patients/{P1}/visits", visit, REC); check("reception cannot add visit", s == 403, b)
s, b, _ = call("POST", f"/api/patients/{P1}/visits", visit, DOC)
ok = s == 201 and len(b["visit"]["rx_items"]) == 4 and b["visit"]["pulse"] == 78 and len(b["visit"]["investigations"]) == 2
check("doctor adds visit with Rx + investigations", ok, b)
V1 = b["visit"]["id"]
rx = b["visit"]["rx_items"]
check("catalog drug linked (lanoxin -> drug_id)", rx[0]["drug_id"] and not rx[2]["drug_id"], rx)
s, b, _ = call("POST", f"/api/patients/{P1}/visits", {"bp_sys": 500}, DOC); check("invalid BP rejected", s == 400, b)

s, b, _ = call("GET", f"/api/patients/{P1}/last-prescription", token=DOC)
names = [r["drug_name"] for r in b["rx_items"]]
check("last prescription excludes stopped drug", s == 200 and names == ["lanoxin", "Tritace", "Spectone"], names)
s, b, _ = call("GET", f"/api/patients/{P1}", token=DOC)
check("patient file: summary + current meds", b["summary"]["visits"] == 1 and b["summary"]["next_visit"] == "2026-12-13" and len(b["current_medications"]) == 3, b)
s, b, _ = call("GET", f"/api/patients/{P1}", token=REC); check("reception sees no meds/problems", "current_medications" not in b and "problems" not in b, b)
s, b, _ = call("GET", f"/api/patients/{P1}/visits", token=REC)
check("reception visit list is trimmed", s == 200 and set(b["visits"][0].keys()) == {"id", "patient_id", "visit_date", "visit_type", "next_visit", "created_at"}, b)

s, b, _ = call("PATCH", f"/api/visits/{V1}", {"rx_items": [{"drug_name": "Lanoxin", "dose": "0.125", "frequency": "1x1", "status": "changed"}], "plan": "Repeat echo"}, DOC)
check("edit visit replaces prescription", s == 200 and len(b["visit"]["rx_items"]) == 1 and b["visit"]["plan"] == "Repeat echo", b)

s, b, _ = call("POST", f"/api/patients/{P1}/problems", {"name": "Atrial fibrillation"}, DOC); check("add problem", s == 201, b)
s, b, _ = call("GET", "/api/visits?date=2026-12-13&by=next_visit", token=REC)
check("reception: who is due on a day", s == 200 and len(b["visits"]) == 1 and b["visits"][0]["patient"]["file_no"] == 1042 and "assessment" not in b["visits"][0], b)

s, b, _ = call("GET", "/api/drugs?q=lan", token=DOC); check("drug autocomplete", s == 200 and b["drugs"][0]["brand_name"] == "Lanoxin", b)
s, b, _ = call("POST", "/api/drugs", {"brand_name": "LANOXIN"}, DOC); check("duplicate drug rejected", s == 409, b)

# --- attachments
img = open(os.path.join(os.path.dirname(__file__), "sample.jpg"), "rb").read()
s, b, _ = call("POST", f"/api/patients/{P1}/attachments?kind=old_card&page=1&caption=" + urllib.parse.quote("كارت قديم"), token=REC, raw=img, ctype="image/jpeg", headers={"X-Filename": urllib.parse.quote("كارت.jpg")})
check("reception uploads old card", s == 201 and b["attachment"]["size_bytes"] == len(img) and b["attachment"]["original_name"] == "كارت.jpg", b)
A1 = b["attachment"]["id"]
s, b, _ = call("POST", f"/api/patients/{P1}/attachments", token=REC, raw=b"hello", ctype="text/plain"); check("non-image rejected", s == 415, b)
s, b, h = call("GET", f"/api/attachments/{A1}/file", token=DOC)
check("download returns identical bytes", s == 200 and b == img and h.get("Content-Type") == "image/jpeg", (s, len(b) if isinstance(b, bytes) else b))
s, b, _ = call("GET", f"/api/attachments/{A1}/file"); check("download needs login", s == 401, b)
s, b, _ = call("PATCH", f"/api/attachments/{A1}", {"ocr_status": "done", "ocr_json": {"header": {"age": "85"}}}, DOC)
check("store OCR result on attachment", s == 200 and b["attachment"]["ocr_json"]["header"]["age"] == "85", b)
s, b, _ = call("DELETE", f"/api/attachments/{A1}", token=REC); check("reception cannot delete files", s == 403, b)

# --- stats / audit
s, b, _ = call("GET", "/api/stats", token=DOC)
check("stats with storage usage", s == 200 and b["counts"]["patients"] == 3 and b["storage"]["files_bytes"] == len(img) and b["storage"]["database_bytes"], b)
s, b, _ = call("GET", f"/api/audit?entity=patient&id={P1}", token=DOC)
check("audit trail: create + update", [h["action"] for h in b["history"]] == ["update", "create"] and b["history"][0]["before"]["file_no"] == 1 and b["history"][0]["after"]["file_no"] == 1042, b)

# --- appointments (today's list)
s, b, _ = call("GET", "/api/appointments?date=2026-11-29", token=REC)
a = [x for x in b["appointments"] if x["patient"]["id"] == P1]
check("visit day auto-marked done", s == 200 and a and a[0]["status"] == "done" and a[0]["visit_id"] == V1, b)
s, b, _ = call("GET", "/api/appointments?date=2026-12-13", token=REC)
check("doctor's follow-up is a request, not a booking", not [x for x in b["appointments"] if x["patient"]["id"] == P1] and any(r["id"] == P1 for r in b["requested"]), b)
s, b, _ = call("POST", "/api/appointments", {"patient_id": P1, "date": "2026-12-13", "status": "scheduled"}, DOC)
check("doctor cannot book appointments", s == 403 and b["error"]["code"] == "forbidden", b)
s, b, _ = call("POST", "/api/appointments", {"patient_id": P1, "date": "2026-12-13", "status": "scheduled"}, REC)
check("assistant books the requested follow-up", s == 201 and b["appointment"]["status"] == "scheduled", b); APPT = b["appointment"]["id"]
s, b, _ = call("GET", "/api/appointments?date=2026-12-13", token=REC)
check("booked follow-up leaves the requested list", not any(r["id"] == P1 for r in b["requested"]), b)
s, b, _ = call("POST", "/api/appointments", {"patient_id": P1, "date": "2026-12-13", "status": "arrived"}, REC)
check("reception checks patient in (same appointment)", s == 201 and b["appointment"]["id"] == APPT and b["appointment"]["status"] == "arrived" and b["appointment"]["arrived_at"], b)
s, b, _ = call("PATCH", f"/api/appointments/{APPT}", {"date": "2026-12-20"}, DOC); check("doctor cannot move appointments", s == 403, b)
s, b, _ = call("PATCH", f"/api/appointments/{APPT}", {"status": "cancelled"}, DOC); check("doctor cannot cancel appointments", s == 403, b)
s, b, _ = call("PATCH", f"/api/appointments/{APPT}", {"status": "done"}, DOC); check("doctor can mark a patient done", s == 200, b)
s, b, _ = call("PATCH", f"/api/appointments/{APPT}", {"status": "arrived"}, REC)
s, b, _ = call("PATCH", f"/api/appointments/{APPT}", {"status": "done"}, REC); check("mark done", s == 200 and b["appointment"]["done_at"], b)
s, b, _ = call("PATCH", f"/api/appointments/{APPT}", {"status": "scheduled"}, REC); check("undo back to scheduled clears times", b["appointment"]["arrived_at"] is None, b)
s, b, _ = call("GET", "/api/patients?q=1043", token=REC); P3 = b["patients"][0]["id"]
s, b, _ = call("POST", "/api/appointments", {"patient_id": P3, "date": "2026-11-30"}, REC)
check("walk-in added to a day as arrived", s == 201 and b["appointment"]["status"] == "arrived", b)
s, b, _ = call("GET", "/api/appointments?date=2026-11-30", token=DOC)
check("day list has counts", b["counts"]["arrived"] == 1, b)
# midnight: checked in on the 30th, seen after midnight (visit dated the 1st)
s, b, _ = call("GET", "/api/appointments?date=2026-12-01", token=DOC)
check("still-waiting patient carries over to the next day", any(a["patient"]["id"] == P3 and a["carried_over"] for a in b["appointments"]), b)
s, b, _ = call("POST", f"/api/patients/{P3}/visits", {"visit_date": "2026-12-01"}, DOC); VM = b["visit"]["id"]
s, b, _ = call("GET", "/api/appointments?date=2026-11-30", token=DOC)
a = [x for x in b["appointments"] if x["patient"]["id"] == P3][0]
check("visit after midnight closes the evening's appointment", a["status"] == "done" and a["visit_id"] == VM, a)
s, b, _ = call("GET", "/api/appointments?date=2026-12-01&since=2000-01-01T00:00:00Z", token=DOC)  # test clock may not be Dec 2026
check("finished after midnight: shown as done on the new day, no duplicate", [x["status"] for x in b["appointments"] if x["patient"]["id"] == P3] == ["done"], b)
# start visit from a specific appointment
s, b, _ = call("POST", "/api/appointments", {"patient_id": P3, "date": "2026-12-10", "status": "arrived"}, REC); AX = b["appointment"]["id"]
s, b, _ = call("POST", f"/api/patients/{P3}/visits", {"visit_date": "2026-12-15", "appointment_id": AX}, DOC); VX = b["visit"]["id"]
s, b, _ = call("GET", "/api/appointments?date=2026-12-10", token=DOC)
a = [x for x in b["appointments"] if x["id"] == AX][0]
check("visit started from an appointment completes exactly that one", a["status"] == "done" and a["visit_id"] == VX, a)
s, b, _ = call("PATCH", f"/api/appointments/{AX}", {"status": "arrived"}, DOC); check("doctor can mark a patient arrived", s == 200, b)
s, b, _ = call("PATCH", f"/api/appointments/{AX}", {"status": "done"}, DOC)
s, b, _ = call("POST", f"/api/patients/{P1}/visits", {"visit_date": "2026-12-01", "visit_type": "follow_up", "next_visit": "2027-01-05"}, DOC); V2 = b["visit"]["id"]
s1, b1, _ = call("GET", "/api/appointments?date=2027-01-05", token=DOC)
check("next visit is listed as requested only", not b1["appointments"] and len(b1["requested"]) == 1, b1)
s, b, _ = call("DELETE", f"/api/visits/{V2}", token=DOC)
s1, b1, _ = call("GET", "/api/appointments?date=2027-01-05", token=DOC); s2, b2, _ = call("GET", "/api/appointments?date=2026-12-01", token=DOC)
check("deleting a visit removes its request and its done mark", not b1["requested"] and not b2["appointments"], (b1, b2))
s, b, _ = call("GET", f"/api/patients/{P1}/appointments?from=2026-12-01", token=REC)
check("patient upcoming appointments", s == 200 and len(b["appointments"]) == 1, b)

# --- images on investigations
s, b, _ = call("GET", f"/api/visits/{V1}", token=DOC); INV = b["visit"]["investigations"][0]["id"]
check("investigations keep entry order", [i["name"] for i in b["visit"]["investigations"]] == ["Echo", "Hb"], b["visit"]["investigations"])
s, b, _ = call("POST", f"/api/patients/{P1}/attachments?investigation_id={INV}", token=DOC, raw=img, ctype="image/jpeg")
check("image attached to investigation", s == 201 and b["attachment"]["investigation_id"] == INV and b["attachment"]["visit_id"] == V1 and b["attachment"]["kind"] == "report", b)
s, b, _ = call("POST", f"/api/patients/{P3}/attachments?investigation_id={INV}", token=DOC, raw=img, ctype="image/jpeg")
check("investigation of another patient rejected", s == 400, b)
s, b, _ = call("PATCH", f"/api/investigations/{INV}", {"result": "EF 55%"}, DOC); check("edit investigation in place", s == 200 and b["investigation"]["result"] == "EF 55%", b)
s, b, _ = call("PATCH", f"/api/investigations/{INV}", {"result": "x"}, REC); check("reception cannot edit investigations", s == 403, b)

# --- security
s, b, _ = call("GET", "/api/patients", token=DOC, origin="https://evil.example"); check("other websites blocked", s == 403, b)
s, b, h = call("OPTIONS", "/api/patients"); check("CORS preflight", s == 204 and "Authorization" in h.get("Access-Control-Allow-Headers", ""), h)
s, b, _ = call("PATCH", f"/api/users/{REC_ID}", {"password": "Taken-over-1"}, DOC); check("doctor cannot change another user's password", s == 403 and b["error"]["code"] == "password_self_only", b)
s, b, _ = call("POST", "/api/auth/password", {"current_password": "Front-desk-1", "new_password": "Front-desk-2"}, REC); check("user changes own password", s == 200 and b["token"], b); REC = b["token"]
s, b, _ = call("PATCH", f"/api/users/{REC_ID}", {"active": False}, DOC); check("doctor deactivates user", s == 200, b)
s, b, _ = call("GET", "/api/patients", token=REC); check("deactivated user's session dies", s == 401, b)
for i in range(8): call("POST", "/api/auth/login", {"username": "dr.moustafa", "password": f"bad{i}"})
s, b, _ = call("POST", "/api/auth/login", {"username": "dr.moustafa", "password": "Heart2026!"}); check("brute force locked out", s == 429, b)

s, b, _ = call("DELETE", f"/api/patients/{P2}", token=DOC); check("soft delete patient", s == 200, b)
s, b, _ = call("GET", f"/api/patients/{P2}", token=DOC); check("deleted patient hidden", s == 404, b)

print(f"\n{sum(r[1] for r in results)}/{len(results)} passed")
