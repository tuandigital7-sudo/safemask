#!/usr/bin/env python3
"""Create App Store version 2.2.0, copy/update 10-lang What's New, attach Build 3, and check readiness."""
import base64
import json
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path

CFG = json.loads(Path("/Users/mrtuan/.config/playnova/appstore-connect.json").read_text())
APP_ID = "6838570167"
BASE = "https://api.appstoreconnect.apple.com"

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
    rlen = sig_der[i + 1]; r = sig_der[i + 2 : i + 2 + rlen].lstrip(b"\x00").rjust(32, b"\x00")
    i = i + 2 + rlen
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
        print(f"HTTP {e.code} {method} {path}: {err_txt[:600]}")
        raise

WHATS_NEW = {
    "en-US": "• New 2027 Midnight Titanium launch screen.\n• True 1-Tap Native Photo Picker & 1-Tap Save directly to Photos.\n• Improved Auto-Redact accuracy when QR codes sit beside ID numbers.\n• SafeMask Pro commercial plans (Lifetime, Yearly & Weekly) now available.",
    "vi": "• Màn hình khởi động Titanium 2027 mới.\n• Chọn ảnh 1 chạm mở thẳng thư viện & Lưu thẳng vào Ảnh 1 chạm.\n• Nâng cấp tự động che CCCD chính xác ngay cả khi nằm cạnh mã QR.\n• Bổ sung gói SafeMask Pro (Trọn đời, Theo năm, Theo tuần).",
    "ja": "• 新しい2027チタニウム起動画面。\n• ワンタップで写真を選択＆写真アプリへ直接保存。\n• QRコード横のID番号も正確に自動検出。\n• SafeMask Proプラン（買い切り・年額・週額）を追加。",
    "de-DE": "• Neuer 2027 Titanium-Startbildschirm.\n• Echter 1-Tipp-Fotoimport und direktes Speichern in Fotos.\n• Verbesserte automatische Erkennung neben QR-Codes.\n• SafeMask Pro (Lebenslang, Jährlich, Wöchentlich) verfügbar.",
    "ko": "• 새로운 2027 티타늄 시작 화면.\n• 원탭 사진 선택 및 사진 앱 직접 저장 지원.\n• QR 코드 옆 신분증 번호 자동 감지 정확도 개선.\n• SafeMask Pro 플랜(평생 소장·연간·주간) 추가.",
    "es-ES": "• Nueva pantalla de inicio Titanium 2027.\n• Selector nativo 1 toque y guardado directo en Fotos.\n• Mayor precisión al ocultar ID junto a códigos QR.\n• Planes SafeMask Pro (De por vida, Anual y Semanal).",
    "fr-FR": "• Nouvel écran de démarrage Titanium 2027.\n• Import photo natif en 1 geste et enregistrement direct dans Photos.\n• Détection améliorée près des codes QR.\n• Offres SafeMask Pro (À vie, Annuel, Hebdo).",
    "zh-Hant": "• 全新 2027 鈦金屬啟動畫面。\n• 一鍵直接開啟相簿並儲存保護後照片。\n• 優化 QR 碼旁證件號碼的自動辨識精度。\n• 推出 SafeMask Pro 方案（終身版、年付、週付）。",
    "pt-BR": "• Nova tela inicial Titanium 2027.\n• Escolha de foto e salvamento direto em Fotos com 1 toque.\n• Precisão aprimorada ao ocultar IDs perto de QR Codes.\n• Planos SafeMask Pro (Vitalício, Anual e Semanal).",
    "ar-SA": "• شاشة بدء تيتانيوم 2027 جديدة.\n• اختيار وحفظ مباشر في الصور بنقرة واحدة.\n• دقة أعلى لإخفاء الهوية بجانب رموز QR.\n• خطط SafeMask Pro (مدى الحياة وسنوي وأسبوعي).",
}

def main():
    versions = req("GET", f"/v1/apps/{APP_ID}/appStoreVersions?limit=10")["data"]
    print("Existing versions:", [(v["attributes"]["versionString"], v["attributes"]["appStoreState"]) for v in versions])

    v22 = next((v for v in versions if v["attributes"]["versionString"] == "2.2.0"), None)
    if not v22:
        v22 = req("POST", "/v1/appStoreVersions", {
            "data": {
                "type": "appStoreVersions",
                "attributes": {
                    "platform": "IOS",
                    "versionString": "2.2.0",
                    "releaseType": "AFTER_APPROVAL",
                },
                "relationships": {"app": {"data": {"type": "apps", "id": APP_ID}}},
            }
        })["data"]
        print("Created version 2.2.0:", v22["id"])
    else:
        print("Version 2.2.0 exists:", v22["id"], v22["attributes"]["appStoreState"])
    v_id = v22["id"]

    # Update What's New for all locales present
    locs = req("GET", f"/v1/appStoreVersions/{v_id}/appStoreVersionLocalizations?limit=50")["data"]
    for loc_obj in locs:
        code = loc_obj["attributes"]["locale"]
        wn = WHATS_NEW.get(code)
        if wn:
            req("PATCH", f"/v1/appStoreVersionLocalizations/{loc_obj['id']}", {
                "data": {
                    "type": "appStoreVersionLocalizations",
                    "id": loc_obj["id"],
                    "attributes": {"whatsNew": wn},
                }
            })
            print(f"  Updated whatsNew for {code}")

    # Check Build 3 processing status
    builds = req("GET", f"/v1/builds?filter[app]={APP_ID}&sort=-uploadedDate&limit=5")["data"]
    for b in builds:
        print("Build:", b["attributes"]["version"], b["attributes"]["processingState"], b["id"])

    b3 = next((b for b in builds if b["attributes"]["version"] == "3"), None)
    if b3 and b3["attributes"]["processingState"] == "VALID":
        req("PATCH", f"/v1/appStoreVersions/{v_id}/relationships/build", {
            "data": {"type": "builds", "id": b3["id"]}
        })
        print("Attached Build 3 to version 2.2.0!")
    else:
        print("Build 3 not VALID yet — will attach once processing completes.")

    # Print IAP & Subscription states
    print("\n=== IAP / SUB STATES ===")
    for x in req("GET", f"/v1/apps/{APP_ID}/inAppPurchasesV2?limit=50")["data"]:
        print("IAPv2:", x["attributes"]["productId"], x["attributes"]["state"], x["id"])
    for g in req("GET", f"/v1/apps/{APP_ID}/subscriptionGroups?limit=20")["data"]:
        for s in req("GET", f"/v1/subscriptionGroups/{g['id']}/subscriptions?limit=20")["data"]:
            print("SUB:", s["attributes"]["productId"], s["attributes"]["state"], s["id"])

if __name__ == "__main__":
    main()
