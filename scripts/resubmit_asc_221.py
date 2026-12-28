#!/usr/bin/env python3
"""
Attach SafeMask 2.2.1 (Build 4) to ASC version ffd17b23-6699-476e-913d-40db54a0f4b9,
mark the rejected reviewSubmissionItem resolved, and resubmit reviewSubmission
96c0aa4e-deba-4288-96fe-c1b6db412206.
"""
import base64
import json
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

CFG = json.loads(Path("/Users/mrtuan/.config/playnova/appstore-connect.json").read_text())
APP_ID = "6838570167"
V22_ID = "ffd17b23-6699-476e-913d-40db54a0f4b9"
SUBMISSION_ID = "96c0aa4e-deba-4288-96fe-c1b6db412206"
BASE = "https://api.appstoreconnect.apple.com"


def b64u(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def make_jwt() -> str:
    h = b64u(json.dumps({"alg": "ES256", "kid": CFG["keyId"], "typ": "JWT"}).encode())
    now = int(time.time())
    p = b64u(json.dumps({"iss": CFG["issuerId"], "iat": now, "exp": now + 1100, "aud": "appstoreconnect-v1"}).encode())
    msg = f"{h}.{p}".encode()
    sig = subprocess.check_output(["openssl", "dgst", "-sha256", "-sign", CFG["p8Path"]], input=msg)
    i = 2 + (sig[1] & 0x7F if sig[1] & 0x80 else 0)
    rl = sig[i + 1]
    r = sig[i + 2 : i + 2 + rl].lstrip(b"\x00").rjust(32, b"\x00")
    i += 2 + rl
    sl = sig[i + 1]
    s = sig[i + 2 : i + 2 + sl].lstrip(b"\x00").rjust(32, b"\x00")
    return f"{h}.{p}.{b64u(r + s)}"


def req(method: str, path: str, body=None):
    tok = make_jwt()
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(
        f"{BASE}{path}",
        data=data,
        headers={"Authorization": f"Bearer {tok}", "Content-Type": "application/json"},
        method=method,
    )
    try:
        with urllib.request.urlopen(r, timeout=30) as resp:
            txt = resp.read().decode()
            return json.loads(txt) if txt else {}
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code} {method} {path}: {e.read().decode(errors='replace')[:800]}")
        return None


def wait_for_build_4(timeout_sec: int = 600):
    deadline = time.time() + timeout_sec
    attempt = 0
    while time.time() < deadline:
        attempt += 1
        res = req("GET", f"/v1/builds?filter[app]={APP_ID}&sort=-uploadedDate&limit=6")
        if res and res.get("data"):
            for b in res["data"]:
                attrs = b["attributes"]
                if str(attrs.get("version")) == "4":
                    state = attrs.get("processingState")
                    print(f"[attempt {attempt}] Build 4 id={b['id']} state={state}", flush=True)
                    if state == "VALID":
                        return b["id"]
                    if state in ("FAILED", "INVALID"):
                        print("Build 4 FAILED/INVALID!", attrs)
                        sys.exit(2)
            else:
                versions = [(b["attributes"].get("version"), b["attributes"].get("processingState")) for b in res["data"]]
                print(f"[attempt {attempt}] Build 4 not listed yet; seen={versions}", flush=True)
        time.sleep(20)
    print("Timed out waiting for Build 4 to become VALID.")
    sys.exit(3)


def main():
    build_id = wait_for_build_4(timeout_sec=660)

    # 1. Check current versionString & update to 2.2.1 if possible
    ver = req("GET", f"/v1/appStoreVersions/{V22_ID}")
    cur_ver = ver["data"]["attributes"]["versionString"] if ver and ver.get("data") else "?"
    cur_state = ver["data"]["attributes"]["appStoreState"] if ver and ver.get("data") else "?"
    print(f"Current version: {cur_ver} ({cur_state})")

    if cur_ver != "2.2.1":
        patch_ver = req("PATCH", f"/v1/appStoreVersions/{V22_ID}", {
            "data": {
                "type": "appStoreVersions",
                "id": V22_ID,
                "attributes": {"versionString": "2.2.1"},
            }
        })
        print("Updated versionString -> 2.2.1:", bool(patch_ver))

    # 2. Attach Build 4
    attach = req("PATCH", f"/v1/appStoreVersions/{V22_ID}/relationships/build", {
        "data": {"type": "builds", "id": build_id}
    })
    print("Attached Build 4:", attach is not None)

    # 3. Inspect reviewSubmission items & resolve any REJECTED item
    sub_items = req("GET", f"/v1/reviewSubmissions/{SUBMISSION_ID}/items?limit=50")
    if sub_items and sub_items.get("data"):
        for it in sub_items["data"]:
            iid = it["id"]
            st = it["attributes"].get("state")
            print(f"  Item {iid}: state={st}")
            if st == "REJECTED":
                res_it = req("PATCH", f"/v1/reviewSubmissionItems/{iid}", {
                    "data": {
                        "type": "reviewSubmissionItems",
                        "id": iid,
                        "attributes": {"resolved": True},
                    }
                })
                print(f"    Marked resolved: {bool(res_it)}")

    # 4. Also inspect reviewSubmission state before resubmitting
    sub_before = req("GET", f"/v1/reviewSubmissions/{SUBMISSION_ID}")
    print("Submission BEFORE resubmit:", sub_before["data"]["attributes"] if sub_before else None)

    # 5. Resubmit reviewSubmission
    resub = req("PATCH", f"/v1/reviewSubmissions/{SUBMISSION_ID}", {
        "data": {
            "type": "reviewSubmissions",
            "id": SUBMISSION_ID,
            "attributes": {"submitted": True},
        }
    })
    print("Resubmitted submission:", bool(resub))
    if resub and resub.get("data"):
        print("Submission AFTER:", resub["data"]["attributes"])

    # 6. Verify final states
    ver_after = req("GET", f"/v1/appStoreVersions/{V22_ID}?include=build")
    if ver_after and ver_after.get("data"):
        print("Version AFTER:", ver_after["data"]["attributes"]["versionString"], ver_after["data"]["attributes"]["appStoreState"])
        print("Included builds:", [(x["id"], x["attributes"].get("version")) for x in ver_after.get("included", []) if x["type"] == "builds"])

    sub_items_after = req("GET", f"/v1/reviewSubmissions/{SUBMISSION_ID}/items?limit=50")
    if sub_items_after and sub_items_after.get("data"):
        for it in sub_items_after["data"]:
            print(f"  Final item {it['id']}: state={it['attributes'].get('state')}")


if __name__ == "__main__":
    main()
