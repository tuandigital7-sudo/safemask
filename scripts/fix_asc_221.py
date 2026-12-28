#!/usr/bin/env python3
"""
Fix Apple Guideline 3.1.2(c) metadata & Review Notes for SafeMask 2.2.x:
- Appends Subscription + Auto-Renewal + Terms of Use (EULA) + Privacy Policy links to ALL 10 locales
- Updates appStoreReviewDetail.notes accurately (removes stale v1.0.0 'no paid IAP' note!)
- Extends Weekly 3-day FREE_TRIAL intro offer to key international reviewer storefronts
"""
import base64
import json
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path

CFG = json.loads(Path("/Users/mrtuan/.config/playnova/appstore-connect.json").read_text())
APP_ID = "6838570167"
V22_ID = "ffd17b23-6699-476e-913d-40db54a0f4b9"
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
    rl = sig[i+1]; r = sig[i+2:i+2+rl].lstrip(b"\x00").rjust(32, b"\x00")
    i += 2 + rl; sl = sig[i+1]; s = sig[i+2:i+2+sl].lstrip(b"\x00").rjust(32, b"\x00")
    return f"{h}.{p}.{b64u(r+s)}"

TOK = make_jwt()

def req(method: str, path: str, body=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(f"{BASE}{path}", data=data, headers={"Authorization": f"Bearer {TOK}", "Content-Type": "application/json"}, method=method)
    try:
        with urllib.request.urlopen(r, timeout=30) as resp:
            txt = resp.read().decode()
            return json.loads(txt) if txt else {}
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code} {method} {path}: {e.read().decode(errors='replace')[:300]}")
        return None

LEGAL_BLOCK = (
    "\n\nSafeMask Pro Plans:\n"
    "• Lifetime: $49.99 one-time purchase (own forever).\n"
    "• Yearly Subscription: $29.99/year.\n"
    "• Weekly Subscription: $4.99/week (3-day free trial where available).\n\n"
    "Payment is charged to your Apple ID account at confirmation of purchase. "
    "Subscriptions automatically renew unless canceled at least 24 hours before the end of the current period. "
    "You can manage or cancel subscriptions anytime in your App Store Account Settings.\n\n"
    "Terms of Use (EULA): https://www.apple.com/legal/internet-services/itunes/dev/stdeula/\n"
    "Privacy Policy: https://safemask.tuandigital.vn/privacy/"
)

NEW_NOTES = (
    "Thank you for reviewing SafeMask: Privacy & Redact v2.2.1 (Build 4).\n\n"
    "1. Key Updates in v2.2.1:\n"
    "- Added SafeMask Pro IAP & Subscriptions: Lifetime Non-Consumable ($49.99), Yearly ($29.99/yr), and Weekly ($4.99/wk, 3-day free trial).\n"
    "- Upgraded Photo Picker to native 1-tap @capacitor/camera (PHPickerViewController) and Save directly to Photos via @capacitor-community/media.\n"
    "- New 2027 Midnight Titanium launch screen & improved offline QR false-positive filtering on banking receipts.\n"
    "- Added explicit Apple Standard EULA link, Privacy Policy link, and auto-renewal disclosures on both the Paywall screen and App Store description (Guideline 3.1.2).\n\n"
    "2. How to Test IAP & Core Features (No Account/Login Required):\n"
    "- Tap the 'Pro' crown button in the top bar (or inside Settings) to open the SafeMask Pro Paywall.\n"
    "- Test selecting Lifetime ($49.99), Yearly ($29.99), or Weekly ($4.99) and tap 'Restore Purchases' right below.\n"
    "- Core redaction tools work completely locally on-device with zero cloud uploads: tap '1-Tap Scan' on Home to score a photo, redact sensitive areas, and save straight to Photos."
)

def main():
    # 1. Update all 10 locale descriptions with EULA + Privacy + Auto-renewal disclosure
    locs = req("GET", f"/v1/appStoreVersions/{V22_ID}/appStoreVersionLocalizations?limit=50")["data"]
    for loc in locs:
        code = loc["attributes"]["locale"]
        desc = loc["attributes"].get("description", "")
        if "stdeula" not in desc.lower():
            new_desc = (desc.rstrip() + LEGAL_BLOCK)[:4000]
            res = req("PATCH", f"/v1/appStoreVersionLocalizations/{loc['id']}", {
                "data": {"type": "appStoreVersionLocalizations", "id": loc["id"], "attributes": {"description": new_desc}}
            })
            print(f"  Updated EULA/Privacy disclosure for {code}:", bool(res))
        else:
            print(f"  {code} already has EULA link")

    # 2. Update App Review Notes accurately for 2.2.1
    detail = req("GET", f"/v1/appStoreVersions/{V22_ID}/appStoreReviewDetail")
    if detail and detail.get("data"):
        did = detail["data"]["id"]
        res = req("PATCH", f"/v1/appStoreReviewDetails/{did}", {
            "data": {"type": "appStoreReviewDetails", "id": did, "attributes": {"notes": NEW_NOTES}}
        })
        print("Updated appStoreReviewDetail notes:", bool(res))

    # 3. Extend Weekly 3-day FREE_TRIAL to major international reviewer storefronts
    wk_id = "6851921753"
    existing_offers = req("GET", f"/v1/subscriptions/{wk_id}/introductoryOffers?limit=200")
    existing_terrs = set()
    if existing_offers and existing_offers.get("data"):
        for o in existing_offers["data"]:
            t_data = o.get("relationships", {}).get("territory", {}).get("data")
            if t_data:
                existing_terrs.add(t_data["id"])
    # Check reviewer territories (Ireland, UK, Vietnam, Singapore, Canada, Australia, Germany, France, Japan, Korea)
    target_terrs = ["IRL", "GBR", "VNM", "SGP", "CAN", "AUS", "DEU", "FRA", "JPN", "KOR", "BRA", "ESP", "ARE", "TWN"]
    added = 0
    for tid in target_terrs:
        if tid in existing_terrs:
            continue
        r = req("POST", "/v1/subscriptionIntroductoryOffers", {
            "data": {
                "type": "subscriptionIntroductoryOffers",
                "attributes": {"duration": "THREE_DAYS", "offerMode": "FREE_TRIAL", "numberOfPeriods": 1},
                "relationships": {
                    "subscription": {"data": {"type": "subscriptions", "id": wk_id}},
                    "territory": {"data": {"type": "territories", "id": tid}},
                },
            }
        })
        if r:
            added += 1
    print(f"Extended Weekly 3-day free trial to +{added} major territories.")

if __name__ == "__main__":
    main()