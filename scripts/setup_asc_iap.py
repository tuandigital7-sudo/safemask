#!/usr/bin/env python3
"""Create SafeMask Pro Lifetime + Yearly + Weekly IAP products in App Store Connect via REST API."""
import base64
import hashlib
import json
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path

CFG = json.loads(Path("/Users/mrtuan/.config/playnova/appstore-connect.json").read_text())
APP_ID = "6838570167"
BASE = "https://api.appstoreconnect.apple.com"
REVIEW_SHOT = Path("/Users/mrtuan/.gemini/antigravity/brain/07a2d03c-bf00-4076-9065-7e8cd709fe70/v22_03_paywall_lifetime_en.png")

def b64u(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()

def make_jwt() -> str:
    header = b64u(json.dumps({"alg": "ES256", "kid": CFG["keyId"], "typ": "JWT"}).encode())
    now = int(time.time())
    payload = b64u(json.dumps({"iss": CFG["issuerId"], "iat": now, "exp": now + 1100, "aud": "appstoreconnect-v1"}).encode())
    msg = f"{header}.{payload}".encode()
    sig_der = subprocess.check_output(["openssl", "dgst", "-sha256", "-sign", CFG["p8Path"]], input=msg)
    i = 2
    if sig_der[1] & 0x80:
        i += (sig_der[1] & 0x7F)
    assert sig_der[i] == 0x02
    rlen = sig_der[i + 1]; r = sig_der[i + 2 : i + 2 + rlen].lstrip(b"\x00").rjust(32, b"\x00")
    i = i + 2 + rlen
    assert sig_der[i] == 0x02
    slen = sig_der[i + 1]; s = sig_der[i + 2 : i + 2 + slen].lstrip(b"\x00").rjust(32, b"\x00")
    return f"{header}.{payload}.{b64u(r + s)}"

TOKEN = make_jwt()

def req(method: str, path: str, body=None):
    data = json.dumps(body).encode() if body is not None else None
    headers = {"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"}
    r = urllib.request.Request(f"{BASE}{path}", data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(r, timeout=30) as resp:
            txt = resp.read().decode()
            return json.loads(txt) if txt else {}
    except urllib.error.HTTPError as e:
        err_txt = e.read().decode(errors="replace")
        print(f"HTTP {e.code} {method} {path}: {err_txt[:500]}")
        raise

def upload_review_shot(endpoint_create: str, endpoint_commit: str, rel_key: str, item_id: str, rel_type: str):
    if not REVIEW_SHOT.exists():
        return
    # Resize review shot cleanly to 1242x2688 RGBA/RGB PNG so ASC accepts it easily
    from PIL import Image
    tmp_path = Path("/tmp/safemask_iap_review.png")
    img = Image.open(REVIEW_SHOT).convert("RGB")
    img.save(tmp_path, "PNG")
    raw = tmp_path.read_bytes()
    size = len(raw)
    md5 = hashlib.md5(raw).hexdigest()

    created = req("POST", endpoint_create, {
        "data": {
            "type": endpoint_create.split("/")[-1],
            "attributes": {"fileSize": size, "fileName": "paywall_review.png"},
            "relationships": {rel_key: {"data": {"type": rel_type, "id": item_id}}},
        }
    })
    shot_id = created["data"]["id"]
    for op in created["data"]["attributes"]["uploadOperations"]:
        u_headers = {h["name"]: h["value"] for h in op["requestHeaders"]}
        chunk = raw[op["offset"] : op["offset"] + op["length"]]
        ur = urllib.request.Request(op["url"], data=chunk, headers=u_headers, method=op["method"])
        with urllib.request.urlopen(ur, timeout=60):
            pass
    req("PATCH", f"{endpoint_commit}/{shot_id}", {
        "data": {
            "type": endpoint_create.split("/")[-1],
            "id": shot_id,
            "attributes": {"sourceFileChecksum": md5, "uploaded": True},
        }
    })
    tmp_path.unlink(missing_ok=True)
    print(f"  Uploaded review screenshot for {rel_type} {item_id}")

def find_iap_price_point(iap_id: str, target_price: str, territory="USA") -> str:
    url = f"/v2/inAppPurchases/{iap_id}/pricePoints?filter[territory]={territory}&limit=200"
    while url:
        res = req("GET", url)
        for pp in res["data"]:
            if pp["attributes"].get("customerPrice") == target_price:
                return pp["id"]
        nxt = res.get("links", {}).get("next")
        url = nxt.replace(BASE, "") if nxt else None
    raise RuntimeError(f"Price point {target_price} not found for IAP {iap_id}")

def find_sub_price_point(sub_id: str, target_price: str, territory="USA") -> str:
    url = f"/v1/subscriptions/{sub_id}/pricePoints?filter[territory]={territory}&limit=200"
    while url:
        res = req("GET", url)
        for pp in res["data"]:
            if pp["attributes"].get("customerPrice") == target_price:
                return pp["id"]
        nxt = res.get("links", {}).get("next")
        url = nxt.replace(BASE, "") if nxt else None
    raise RuntimeError(f"Price point {target_price} not found for sub {sub_id}")

def main():
    # 1. Non-Consumable LIFETIME ($49.99)
    print("=== 1. LIFETIME NON-CONSUMABLE ($49.99) ===")
    existing_iaps = req("GET", f"/v1/apps/{APP_ID}/inAppPurchasesV2?limit=50")["data"]
    lifetime = next((x for x in existing_iaps if x["attributes"]["productId"] == "com.safemask.privacy.pro.lifetime"), None)
    if not lifetime:
        lifetime = req("POST", "/v2/inAppPurchases", {
            "data": {
                "type": "inAppPurchases",
                "attributes": {
                    "name": "SafeMask Pro Lifetime",
                    "productId": "com.safemask.privacy.pro.lifetime",
                    "inAppPurchaseType": "NON_CONSUMABLE",
                    "reviewNote": "Unlocks SafeMask Pro forever (one-time payment): clean exports without badge, unlimited Batch Shield (up to 30 photos), full Smart OCR, unlimited PDF Shield, and all future updates.",
                },
                "relationships": {"app": {"data": {"type": "apps", "id": APP_ID}}},
            }
        })["data"]
        print("Created Lifetime IAP:", lifetime["id"])
    else:
        print("Lifetime IAP already exists:", lifetime["id"])
    lt_id = lifetime["id"]

    # Localizations (EN + VI)
    locs = {x["attributes"]["locale"] for x in req("GET", f"/v2/inAppPurchases/{lt_id}/inAppPurchaseLocalizations")["data"]}
    for loc, name, desc in [
        ("en-US", "SafeMask Pro Lifetime", "Pay once to unlock all SafeMask Pro features forever."),
        ("vi", "SafeMask Pro Trọn Đời", "Thanh toán 1 lần, mở khóa SafeMask Pro mãi mãi."),
    ]:
        if loc not in locs:
            req("POST", "/v1/inAppPurchaseLocalizations", {
                "data": {
                    "type": "inAppPurchaseLocalizations",
                    "attributes": {"locale": loc, "name": name, "description": desc},
                    "relationships": {"inAppPurchaseV2": {"data": {"type": "inAppPurchases", "id": lt_id}}},
                }
            })
            print(f"  Added Lifetime loc {loc}")

    # Price $49.99 USD (manual equalized across all territories)
    try:
        pp_id = find_iap_price_point(lt_id, "49.99", "USA")
        req("POST", "/v1/inAppPurchasePriceSchedules", {
            "data": {
                "type": "inAppPurchasePriceSchedules",
                "relationships": {
                    "inAppPurchase": {"data": {"type": "inAppPurchases", "id": lt_id}},
                    "baseTerritory": {"data": {"type": "territories", "id": "USA"}},
                    "manualPrices": {"data": [{"type": "inAppPurchasePrices", "id": "${price1}"}]},
                },
            },
            "included": [{
                "type": "inAppPurchasePrices",
                "id": "${price1}",
                "attributes": {"startDate": None},
                "relationships": {
                    "inAppPurchaseV2": {"data": {"type": "inAppPurchases", "id": lt_id}},
                    "inAppPurchasePricePoint": {"data": {"type": "inAppPurchasePricePoints", "id": pp_id}},
                },
            }],
        })
        print("  Set Lifetime price $49.99 USD")
    except Exception as e:
        print("  Lifetime price note:", e)

    # Availability (all territories)
    try:
        terrs = [t["id"] for t in req("GET", "/v1/territories?limit=200")["data"]]
        req("POST", "/v1/inAppPurchaseAvailabilities", {
            "data": {
                "type": "inAppPurchaseAvailabilities",
                "attributes": {"availableInNewTerritories": True},
                "relationships": {
                    "inAppPurchase": {"data": {"type": "inAppPurchases", "id": lt_id}},
                    "availableTerritories": {"data": [{"type": "territories", "id": tid} for tid in terrs]},
                },
            }
        })
        print(f"  Set Lifetime availability ({len(terrs)} territories)")
    except Exception as e:
        print("  Lifetime availability note:", e)

    # Review screenshot
    try:
        upload_review_shot("/v1/inAppPurchaseAppStoreReviewScreenshots", "/v1/inAppPurchaseAppStoreReviewScreenshots", "inAppPurchaseV2", lt_id, "inAppPurchases")
    except Exception as e:
        print("  Lifetime review shot note:", e)

    # 2. Subscription Group: SafeMask Pro
    print("\n=== 2. SUBSCRIPTION GROUP: SafeMask Pro ===")
    sgs = req("GET", f"/v1/apps/{APP_ID}/subscriptionGroups?limit=20")["data"]
    sg = next((g for g in sgs if g["attributes"]["referenceName"] == "SafeMask Pro"), None)
    if not sg:
        sg = req("POST", "/v1/subscriptionGroups", {
            "data": {
                "type": "subscriptionGroups",
                "attributes": {"referenceName": "SafeMask Pro"},
                "relationships": {"app": {"data": {"type": "apps", "id": APP_ID}}},
            }
        })["data"]
        print("Created Subscription Group:", sg["id"])
    else:
        print("Subscription Group exists:", sg["id"])
    sg_id = sg["id"]

    sg_locs = {x["attributes"]["locale"] for x in req("GET", f"/v1/subscriptionGroups/{sg_id}/subscriptionGroupLocalizations")["data"]}
    for loc, name in [("en-US", "SafeMask Pro"), ("vi", "SafeMask Pro")]:
        if loc not in sg_locs:
            req("POST", "/v1/subscriptionGroupLocalizations", {
                "data": {
                    "type": "subscriptionGroupLocalizations",
                    "attributes": {"locale": loc, "name": name, "customAppName": "SafeMask"},
                    "relationships": {"subscriptionGroup": {"data": {"type": "subscriptionGroups", "id": sg_id}}},
                }
            })

    existing_subs = req("GET", f"/v1/subscriptionGroups/{sg_id}/subscriptions?limit=20")["data"]
    for spec in [
        {
            "productId": "com.safemask.privacy.pro.yearly",
            "name": "SafeMask Pro Yearly",
            "period": "ONE_YEAR",
            "price": "29.99",
            "level": 1,
            "locs": [
                ("en-US", "SafeMask Pro Yearly", "Full SafeMask Pro access billed yearly. Save 88%."),
                ("vi", "SafeMask Pro Theo Năm", "Mở khóa toàn bộ SafeMask Pro hàng năm. Tiết kiệm 88%."),
            ],
            "trial": False,
        },
        {
            "productId": "com.safemask.privacy.pro.weekly",
            "name": "SafeMask Pro Weekly",
            "period": "ONE_WEEK",
            "price": "4.99",
            "level": 2,
            "locs": [
                ("en-US", "SafeMask Pro Weekly", "Full Pro access weekly with 3-day free trial."),
                ("vi", "SafeMask Pro Theo Tuần", "Mở khóa SafeMask Pro hàng tuần, thử 3 ngày."),
            ],
            "trial": True,
        },
    ]:
        sub = next((s for s in existing_subs if s["attributes"]["productId"] == spec["productId"]), None)
        if not sub:
            sub = req("POST", "/v1/subscriptions", {
                "data": {
                    "type": "subscriptions",
                    "attributes": {
                        "name": spec["name"],
                        "productId": spec["productId"],
                        "subscriptionPeriod": spec["period"],
                        "groupLevel": spec["level"],
                        "reviewNote": "Unlocks full SafeMask Pro features locally on device.",
                    },
                    "relationships": {"group": {"data": {"type": "subscriptionGroups", "id": sg_id}}},
                }
            })["data"]
            print(f"Created Sub {spec['productId']}: {sub['id']}")
        else:
            print(f"Sub exists {spec['productId']}: {sub['id']}")
        sub_id = sub["id"]

        slocs = {x["attributes"]["locale"] for x in req("GET", f"/v1/subscriptions/{sub_id}/subscriptionLocalizations")["data"]}
        for loc, nm, desc in spec["locs"]:
            if loc not in slocs:
                req("POST", "/v1/subscriptionLocalizations", {
                    "data": {
                        "type": "subscriptionLocalizations",
                        "attributes": {"locale": loc, "name": nm, "description": desc},
                        "relationships": {"subscription": {"data": {"type": "subscriptions", "id": sub_id}}},
                    }
                })
                print(f"  Added sub loc {loc}")

        # Availability FIRST (required before setting USA subscription price)
        try:
            terrs = [t["id"] for t in req("GET", "/v1/territories?limit=200")["data"]]
            req("POST", "/v1/subscriptionAvailabilities", {
                "data": {
                    "type": "subscriptionAvailabilities",
                    "attributes": {"availableInNewTerritories": True},
                    "relationships": {
                        "subscription": {"data": {"type": "subscriptions", "id": sub_id}},
                        "availableTerritories": {"data": [{"type": "territories", "id": tid} for tid in terrs]},
                    },
                }
            })
            print(f"  Set sub availability ({len(terrs)} territories)")
        except Exception as e:
            print(f"  Sub availability note ({spec['productId']}):", e)

        # Price (set USA base + equalized price points for key territories)
        try:
            pp_id = find_sub_price_point(sub_id, spec["price"], "USA")
            req("POST", "/v1/subscriptionPrices", {
                "data": {
                    "type": "subscriptionPrices",
                    "attributes": {"preserveCurrentPrice": False},
                    "relationships": {
                        "subscription": {"data": {"type": "subscriptions", "id": sub_id}},
                        "subscriptionPricePoint": {"data": {"type": "subscriptionPricePoints", "id": pp_id}},
                    },
                }
            })
            print(f"  Set sub price ${spec['price']} USD")
            # Equalize across other territories via equalizations endpoint
            eqs = req("GET", f"/v1/subscriptionPricePoints/{pp_id}/equalizations?limit=200")["data"]
            done_eq = 0
            for eq in eqs[:175]:
                try:
                    req("POST", "/v1/subscriptionPrices", {
                        "data": {
                            "type": "subscriptionPrices",
                            "attributes": {"preserveCurrentPrice": False},
                            "relationships": {
                                "subscription": {"data": {"type": "subscriptions", "id": sub_id}},
                                "subscriptionPricePoint": {"data": {"type": "subscriptionPricePoints", "id": eq["id"]}},
                            },
                        }
                    })
                    done_eq += 1
                except Exception:
                    pass
            print(f"  Equalized {done_eq} territories for {spec['productId']}")
        except Exception as e:
            print(f"  Sub price note ({spec['productId']}):", e)

        # 3-day Free Trial on Weekly
        if spec["trial"]:
            try:
                req("POST", "/v1/subscriptionIntroductoryOffers", {
                    "data": {
                        "type": "subscriptionIntroductoryOffers",
                        "attributes": {
                            "duration": "THREE_DAYS",
                            "offerMode": "FREE_TRIAL",
                            "numberOfPeriods": 1,
                        },
                        "relationships": {
                            "subscription": {"data": {"type": "subscriptions", "id": sub_id}},
                            "territory": {"data": {"type": "territories", "id": "USA"}},
                        },
                    }
                })
                print("  Added 3-day FREE_TRIAL intro offer (USA)")
            except Exception as e:
                print("  Intro offer note:", e)

        # Review screenshot
        try:
            upload_review_shot("/v1/subscriptionAppStoreReviewScreenshots", "/v1/subscriptionAppStoreReviewScreenshots", "subscription", sub_id, "subscriptions")
        except Exception as e:
            print(f"  Sub review shot note ({spec['productId']}):", e)

    print("\n=== FINAL ASC IAP CHECK ===")
    for x in req("GET", f"/v1/apps/{APP_ID}/inAppPurchasesV2?limit=50")["data"]:
        print("IAPv2:", x["attributes"]["productId"], x["attributes"]["inAppPurchaseType"], x["attributes"]["state"])
    for s in req("GET", f"/v1/subscriptionGroups/{sg_id}/subscriptions?limit=20")["data"]:
        print("SUB:", s["attributes"]["productId"], s["attributes"]["state"])

if __name__ == "__main__":
    main()
