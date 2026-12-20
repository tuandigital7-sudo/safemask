#!/usr/bin/env python3
"""
SafeMask 2.0 Automated Google Play Developer API v3 Uploader (PlayNova Labs)
Uploads signed `app-release.aab` + all 10 localized store listings + 10-language
screenshots & featureGraphics to Google Play Console (`com.safemask.privacy`).

Usage:
  GOOGLE_PLAY_JSON=/path/to/service-account.json python3 scripts/push_google_play_api.py --track production
"""
import argparse
import glob
import json
import os
import sys
import urllib.error
import urllib.request

PACKAGE_NAME = "com.safemask.privacy"
ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_AAB = os.path.join(ROOT_DIR, "store-assets-2027", "SafeMask-v2.0.0-release.aab")
FASTLANE_ANDROID = os.path.join(ROOT_DIR, "store-assets-2027", "fastlane", "android")


def get_access_token(sa_json_path: str) -> str:
    try:
        from google.auth.transport.requests import Request
        from google.oauth2 import service_account
    except ImportError:
        raise RuntimeError("Install google-auth: pip install google-auth requests")

    creds = service_account.Credentials.from_service_account_file(
        sa_json_path,
        scopes=["https://www.googleapis.com/auth/androidpublisher"],
    )
    creds.refresh(Request())
    return creds.token


def api_req(method: str, url: str, token: str, body=None, content_type="application/json"):
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8") if isinstance(body, dict) else body
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Authorization", f"Bearer {token}")
    if data is not None:
        req.add_header("Content-Type", content_type)
    with urllib.request.urlopen(req, timeout=120) as resp:
        raw = resp.read().decode("utf-8")
        return json.loads(raw) if raw else {}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--track", default="internal", choices=["internal", "alpha", "beta", "production"])
    parser.add_argument("--aab", default=DEFAULT_AAB)
    parser.add_argument("--key", default=os.environ.get("GOOGLE_PLAY_JSON", ""))
    args = parser.parse_args()

    if not args.key or not os.path.exists(args.key):
        print(json.dumps({
            "status": "MISSING_SERVICE_ACCOUNT_KEY",
            "message": "GOOGLE_PLAY_JSON service-account key not found on disk. First-time Play Console app creation or Service Account JSON required.",
            "aab_ready": os.path.exists(args.aab),
            "aab_path": args.aab,
        }, indent=2))
        sys.exit(2)

    token = get_access_token(args.key)
    base = f"https://androidpublisher.googleapis.com/androidpublisher/v3/applications/{PACKAGE_NAME}"
    upload_base = f"https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/{PACKAGE_NAME}"

    # 1. Create Edit session
    edit = api_req("POST", f"{base}/edits", token, {})
    edit_id = edit["id"]

    # 2. Upload signed AAB
    with open(args.aab, "rb") as f:
        aab_bytes = f.read()
    bundle = api_req(
        "POST",
        f"{upload_base}/edits/{edit_id}/bundles?uploadType=media",
        token,
        aab_bytes,
        content_type="application/octet-stream",
    )
    version_code = bundle["versionCode"]

    # 3. Upload 10-Language Listings + Feature Graphics + Phone Screenshots
    release_notes = []
    for lang_dir in sorted(glob.glob(os.path.join(FASTLANE_ANDROID, "*"))):
        if not os.path.isdir(lang_dir):
            continue
        lang = os.path.basename(lang_dir)
        title = open(os.path.join(lang_dir, "title.txt"), encoding="utf-8").read().strip()
        short_d = open(os.path.join(lang_dir, "short_description.txt"), encoding="utf-8").read().strip()
        full_d = open(os.path.join(lang_dir, "full_description.txt"), encoding="utf-8").read().strip()
        cl_file = os.path.join(lang_dir, "changelogs", "2.txt")
        if os.path.exists(cl_file):
            release_notes.append({"language": lang, "text": open(cl_file, encoding="utf-8").read().strip()})

        api_req(
            "PUT",
            f"{base}/edits/{edit_id}/listings/{lang}",
            token,
            {"language": lang, "title": title, "shortDescription": short_d, "fullDescription": full_d},
        )

        fg_file = os.path.join(lang_dir, "images", "featureGraphic.jpg")
        if os.path.exists(fg_file):
            api_req("DELETE", f"{base}/edits/{edit_id}/listings/{lang}/featureGraphic", token)
            api_req(
                "POST",
                f"{upload_base}/edits/{edit_id}/listings/{lang}/featureGraphic?uploadType=media",
                token,
                open(fg_file, "rb").read(),
                "image/jpeg",
            )

        shots = sorted(glob.glob(os.path.join(lang_dir, "images", "phoneScreenshots", "*.jpg")))
        if shots:
            api_req("DELETE", f"{base}/edits/{edit_id}/listings/{lang}/phoneScreenshots", token)
            for s in shots:
                api_req(
                    "POST",
                    f"{upload_base}/edits/{edit_id}/listings/{lang}/phoneScreenshots?uploadType=media",
                    token,
                    open(s, "rb").read(),
                    "image/jpeg",
                )

    # 4. Assign Track & Commit Edit
    api_req(
        "PUT",
        f"{base}/edits/{edit_id}/tracks/{args.track}",
        token,
        {
            "track": args.track,
            "releases": [{
                "versionCodes": [str(version_code)],
                "status": "completed",
                "releaseNotes": release_notes,
            }],
        },
    )
    committed = api_req("POST", f"{base}/edits/{edit_id}:commit", token)
    print(json.dumps({"status": "SUCCESS", "versionCode": version_code, "edit": committed}, indent=2))


if __name__ == "__main__":
    main()
