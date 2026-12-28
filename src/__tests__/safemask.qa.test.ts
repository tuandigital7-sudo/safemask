import { describe, it, expect, beforeEach } from 'vitest';
import {
  buildSanitizedOutput,
  restoreSanitizedText,
  scanSensitiveText,
} from '../engines/textSanitizerEngine';
import {
  getLocalAnalyticsEvents,
  sanitizeAnalyticsProps,
  setAnalyticsConsent,
  trackEvent,
} from '../services/analytics';
import { billingService } from '../services/billing/BillingService';
import { PRICING_CONFIG } from '../config/pricing';
import {
  addHistoryEntry,
  clearAllHistory,
  getHistory,
  saveWatermarkPreset,
  deleteWatermarkPreset,
  getSavedWatermarkPresets,
} from '../services/history';
import { translations } from '../i18n/translations';
import { SUPPORTED_LANGUAGES } from '../i18n/languages';
import { inspectImageMetadata } from '../engines/metadataEngine';
import { computePostFixScore, computeScoreFromFindings } from '../engines/privacyScoreEngine';
import { extractSensitiveBoxesFromWords } from '../engines/ocrEngine';
import {
  dedupeRedactionBoxes,
  scanQrFinderBoxesFromGrayscale,
} from '../engines/visionDetectEngine';
import {
  CURRENT_BUNDLE_VERSION,
  getStoredBundleHash,
  purgeAllLocalVaultData,
} from '../services/otaService';

describe('SafeMask QA Suite', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('1. AI Privacy Copy – Text Sanitizer', () => {
    it('detects and masks Vietnamese phone, email, CCCD, bank account, and address', () => {
      const sample =
        'Liên hệ tôi qua 0987654321, email abc@gmail.com. CCCD: 034092001234, STK: 19034567890123. Địa chỉ: 45 Lê Lợi, Thái Bình.';
      const entities = scanSensitiveText(sample);
      const { sanitizedText, tokenToOriginal } = buildSanitizedOutput(sample, entities);

      expect(sanitizedText).toContain('[PHONE_1]');
      expect(sanitizedText).toContain('[EMAIL_1]');
      expect(sanitizedText).toContain('[ID_1]');
      expect(sanitizedText).toContain('[ACCOUNT_1]');
      expect(sanitizedText).toContain('[ADDRESS_1]');
      expect(sanitizedText).not.toContain('0987654321');
      expect(sanitizedText).not.toContain('abc@gmail.com');
      expect(sanitizedText).not.toContain('034092001234');

      // Restores exact original text from in-memory mapping
      const restored = restoreSanitizedText(sanitizedText, tokenToOriginal);
      expect(restored).toBe(sample);

      // Must NEVER persist sensitive text or mapping to localStorage
      expect(localStorage.length).toBe(0);
    });

    it('detects US SSN, US phone numbers, and global emails for English primary market', () => {
      const sample = 'Call (415) 555-0198 or email jane.doe@acme.com. SSN: 123-45-6789.';
      const entities = scanSensitiveText(sample);
      const { sanitizedText, tokenToOriginal } = buildSanitizedOutput(sample, entities);

      expect(sanitizedText).toContain('[PHONE_1]');
      expect(sanitizedText).toContain('[EMAIL_1]');
      expect(sanitizedText).toContain('[ID_1]');
      expect(sanitizedText).not.toContain('123-45-6789');
      expect(sanitizedText).not.toContain('(415) 555-0198');
      expect(restoreSanitizedText(sanitizedText, tokenToOriginal)).toBe(sample);
    });

    it('supports selective entity toggle and custom terms', () => {
      const text = 'Contact 0987654321 about ProjectApollo and test@demo.io';
      const entities = scanSensitiveText(text, ['ProjectApollo']);
      expect(entities.some((e) => e.type === 'CUSTOM' && e.original === 'ProjectApollo')).toBe(true);

      // Disable email masking
      const toggled = entities.map((e) =>
        e.type === 'EMAIL' ? { ...e, enabled: false } : e
      );
      const { sanitizedText } = buildSanitizedOutput(text, toggled);
      expect(sanitizedText).toContain('[PHONE_1]');
      expect(sanitizedText).toContain('[CUSTOM_1]');
      expect(sanitizedText).toContain('test@demo.io');
    });
  });

  describe('2. Privacy-First Analytics Guard', () => {
    it('strips all sensitive properties and allows only safe metadata keys', () => {
      const clean = sanitizeAnalyticsProps({
        tool: 'image-shield',
        count: 3,
        phone: '0987654321',
        email: 'secret@example.com',
        cccd: '034092001234',
        gps: '20.44, 106.33',
        text: 'confidential contract',
        image: 'data:image/png;base64,...',
      });

      expect(clean).toEqual({ tool: 'image-shield', count: 3 });
    });

    it('respects user opt-out consent and wipes local logs', () => {
      setAnalyticsConsent(true);
      trackEvent('app_open', { lang: 'vi' });
      expect(getLocalAnalyticsEvents().length).toBe(1);

      setAnalyticsConsent(false);
      expect(getLocalAnalyticsEvents().length).toBe(0);
      const blocked = trackEvent('image_import', { tool: 'image-shield' });
      expect(blocked).toBeNull();
    });
  });

  describe('3. Monetization & Dev Billing Adapter', () => {
    it('loads configurable pricing plans without hard-coding', () => {
      expect(PRICING_CONFIG.plans.map((p) => p.id)).toEqual(['lifetime', 'yearly', 'weekly']);
      expect(PRICING_CONFIG.plans[0].priceUsd).toBe(49.99);
      expect(PRICING_CONFIG.plans[1].priceUsd).toBe(29.99);
      expect(PRICING_CONFIG.plans[2].priceUsd).toBe(4.99);
    });

    it('supports purchase, restore, and reset in DevMockBillingAdapter with honest flags', async () => {
      const initial = await billingService.getEntitlement();
      expect(initial.isPro).toBe(false);
      expect(initial.isProductionVerified).toBe(false);

      const res = await billingService.purchase('yearly');
      expect(res.status).toBe('purchased');
      expect(res.entitlement?.isPro).toBe(true);
      expect(res.entitlement?.activePlan).toBe('yearly');
      expect(res.entitlement?.isProductionVerified).toBe(false);

      const restored = await billingService.restore();
      expect(restored.status).toBe('purchased');

      if (billingService.resetDevMock) {
        const reset = await billingService.resetDevMock();
        expect(reset.isPro).toBe(false);
      }
    });
  });

  describe('4. Metadata-Only History & Saved Watermark Presets', () => {
    it('stores minimal history metadata and clears cleanly', () => {
      addHistoryEntry({ tool: 'image-shield', itemCount: 1, regionsRedacted: 4 });
      addHistoryEntry({ tool: 'pdf-shield', itemCount: 2, regionsRedacted: 3 });
      expect(getHistory().length).toBe(2);

      clearAllHistory();
      expect(getHistory().length).toBe(0);
    });

    it('saves and deletes custom watermark presets', () => {
      const before = getSavedWatermarkPresets().length;
      saveWatermarkPreset({
        id: 'test-preset-1',
        name: 'Bank KYC',
        config: {
          enabled: true,
          text: 'FOR BANK KYC ONLY',
          position: 'tiled',
          fontSize: 24,
          opacity: 0.3,
          color: '#10B981',
          rotation: -30,
          fontFamily: 'sans-serif',
          includeTimestamp: true,
        },
      });
      expect(getSavedWatermarkPresets().length).toBe(before + 1);

      deleteWatermarkPreset('test-preset-1');
      expect(getSavedWatermarkPresets().length).toBe(before);
    });
  });

  describe('5. Global 10-Language i18n Key Parity, RTL & Zero Jargon Check', () => {
    it('has 100% matching translation keys across all 10 supported global languages', () => {
      expect(SUPPORTED_LANGUAGES.length).toBe(10);
      const enKeys = Object.keys(translations.en).sort();
      for (const meta of SUPPORTED_LANGUAGES) {
        const langKeys = Object.keys(translations[meta.code]).sort();
        expect(langKeys, `Key mismatch in locale "${meta.code}"`).toEqual(enKeys);
      }
    });

    it('contains zero raw developer jargon across all 10 languages', () => {
      const forbidden = [
        'exifr',
        'traineddata',
        'localStorage',
        'StoreKit/Play',
        'BILLING_AND_CREDENTIALS',
        'DEV MODE',
      ];
      for (const meta of SUPPORTED_LANGUAGES) {
        for (const [k, val] of Object.entries(translations[meta.code])) {
          for (const term of forbidden) {
            expect(val, `Key ${meta.code}.${k} leaked "${term}"`).not.toContain(term);
          }
        }
      }
    });

    it('detects at least 2 local PII entities in every single language sampleText', () => {
      for (const meta of SUPPORTED_LANGUAGES) {
        const ents = scanSensitiveText(meta.sampleText);
        expect(
          ents.length,
          `Expected >= 2 entities in ${meta.code} sample: ${meta.sampleText}`
        ).toBeGreaterThanOrEqual(2);
      }
    });
  });

  describe('8. Multi-Word Smart OCR Line & Span Detection', () => {
    it('detects spaced US/VN phone numbers and 16-digit cards across multiple OCR words without swallowing prefix labels', () => {
      const mockWords = [
        // Line 1: "Hotline: 0984 683 999"
        { text: 'Hotline:', bbox: { x0: 40, y0: 50, x1: 120, y1: 75 } },
        { text: '0984', bbox: { x0: 135, y0: 50, x1: 185, y1: 75 } },
        { text: '683', bbox: { x0: 195, y0: 50, x1: 235, y1: 75 } },
        { text: '999', bbox: { x0: 245, y0: 50, x1: 285, y1: 75 } },
        // Line 2: "Card 4532 1234 5678 9012"
        { text: 'Card', bbox: { x0: 40, y0: 120, x1: 90, y1: 145 } },
        { text: '4532', bbox: { x0: 105, y0: 120, x1: 155, y1: 145 } },
        { text: '1234', bbox: { x0: 165, y0: 120, x1: 215, y1: 145 } },
        { text: '5678', bbox: { x0: 225, y0: 120, x1: 275, y1: 145 } },
        { text: '9012', bbox: { x0: 285, y0: 120, x1: 335, y1: 145 } },
        // Line 3: Single-word email + US spaced phone "(415) 555-0198"
        { text: 'ceo@safemask.app', bbox: { x0: 40, y0: 190, x1: 220, y1: 215 } },
        { text: '(415)', bbox: { x0: 260, y0: 190, x1: 310, y1: 215 } },
        { text: '555-0198', bbox: { x0: 320, y0: 190, x1: 410, y1: 215 } },
      ];

      const boxes = extractSensitiveBoxesFromWords(mockWords, 1000, 1000);
      const labels = boxes.map((b) => b.label);

      expect(labels).toContain('PHONE');
      expect(labels).toContain('CARD / ACCT');
      expect(labels).toContain('EMAIL');
      expect(boxes.filter((b) => b.label === 'PHONE').length).toBe(2);

      // Line 4: 12-digit ID/CCCD must be classified as ID / CCCD (never misclassified as 10-digit PHONE)
      const idBoxes = extractSensitiveBoxesFromWords(
        [{ text: '034092001234', bbox: { x0: 40, y0: 260, x1: 240, y1: 285 } }],
        1000,
        1000
      );
      expect(idBoxes.length).toBe(1);
      expect(idBoxes[0].label).toBe('ID / CCCD');
    });
  });

  describe('6. Metadata Cleaner Safety Check', () => {
    it('reports 0 metadata fields on a clean synthetic blob', async () => {
      const emptyBlob = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], {
        type: 'image/png',
      });
      const result = await inspectImageMetadata(emptyBlob);
      expect(result.rawCount).toBe(0);
      expect(result.hasGps).toBe(false);
    });

    it('ignores intrinsic PNG IHDR structural dimensions so clean PNG screenshots score 100/100', async () => {
      const fs = await import('node:fs');
      const pngPath =
        '/Users/mrtuan/.gemini/antigravity/brain/07a2d03c-bf00-4076-9065-7e8cd709fe70/scratch/qa_samples/sample_transparent.png';
      if (fs.existsSync(pngPath)) {
        const buf = fs.readFileSync(pngPath);
        const pngBlob = new Blob([buf], { type: 'image/png' });
        const result = await inspectImageMetadata(pngBlob);
        expect(result.rawCount).toBe(0);
        expect(result.hasGps).toBe(false);
      }
    });
  });

  describe('7. Photo Privacy Score Engine (0-100)', () => {
    it('returns 100 A+ when no metadata or sensitive OCR regions exist', () => {
      const res = computeScoreFromFindings({ fields: [], hasGps: false, rawCount: 0 }, []);
      expect(res.score).toBe(100);
      expect(res.grade).toBe('A+');
      expect(res.riskLevel).toBe('safe');
    });

    it('deducts points accurately for exposed GPS, device EXIF, and OCR ID/Phone', () => {
      const res = computeScoreFromFindings(
        {
          fields: [{ key: 'Make', value: 'Apple', sensitive: true }],
          hasGps: true,
          gpsSummary: '20.4463, 106.3366',
          deviceSummary: 'Apple iPhone 17 Pro Max',
          rawCount: 5,
        },
        [
          { id: '1', x: 0.1, y: 0.1, width: 0.2, height: 0.1, mode: 'blackout', label: 'ID / CCCD' },
          { id: '2', x: 0.1, y: 0.3, width: 0.2, height: 0.1, mode: 'blackout', label: 'PHONE' },
        ]
      );
      // 100 - 35 (GPS) - 10 (Device) - 28 (ID) - 18 (Phone) = 9
      expect(res.score).toBe(9);
      expect(res.grade).toBe('F');
      expect(res.riskLevel).toBe('danger');
      expect(res.issues.length).toBe(4);
    });

    it('deducts points for exposed QR CODE and FACE regions from Vision Engine', () => {
      const res = computeScoreFromFindings({ fields: [], hasGps: false, rawCount: 0 }, [
        { id: 'q1', x: 0.5, y: 0.5, width: 0.2, height: 0.2, mode: 'blackout', label: 'QR CODE', source: 'vision' },
        { id: 'f1', x: 0.1, y: 0.1, width: 0.2, height: 0.2, mode: 'blur', label: 'FACE', source: 'vision' },
      ]);
      // 100 - 26 (QR) - 15 (FACE) = 59
      expect(res.score).toBe(59);
      expect(res.riskLevel).toBe('caution');
    });
  });

  describe('9. Offline QR Finder-Pattern Vision Engine & Cloud-OTA Vault', () => {
    it('detects synthetic QR code finder triplets (1:1:3:1:1) locally in pure grayscale buffer', () => {
      const W = 220;
      const H = 220;
      const gray = new Uint8Array(W * H).fill(245);

      // Draw a 7x7 module finder pattern (mod = 4px -> 28x28px) at (ox, oy)
      const drawFinder = (ox: number, oy: number, mod = 4) => {
        for (let my = 0; my < 7; my++) {
          for (let mx = 0; mx < 7; mx++) {
            const isBorder = mx === 0 || mx === 6 || my === 0 || my === 6;
            const isCore = mx >= 2 && mx <= 4 && my >= 2 && my <= 4;
            const val = isBorder || isCore ? 15 : 245;
            for (let py = 0; py < mod; py++) {
              for (let px = 0; px < mod; px++) {
                gray[(oy + my * mod + py) * W + (ox + mx * mod + px)] = val;
              }
            }
          }
        }
      };

      drawFinder(40, 40, 4);
      drawFinder(124, 40, 4);
      drawFinder(40, 124, 4);
      // Add realistic QR data modules inside the grid so interior density matches real QR codes (~35-55%)
      for (let my = 0; my < 28; my++) {
        for (let mx = 0; mx < 28; mx++) {
          if ((mx < 8 && my < 8) || (mx > 19 && my < 8) || (mx < 8 && my > 19)) continue;
          if ((mx * 7 + my * 13) % 2 === 0) {
            for (let py = 0; py < 4; py++) {
              for (let px = 0; px < 4; px++) {
                gray[(40 + my * 4 + py) * W + (40 + mx * 4 + px)] = 15;
              }
            }
          }
        }
      }

      const found = scanQrFinderBoxesFromGrayscale(gray, W, H);
      expect(found.length).toBe(1);
      expect(found[0].x).toBeLessThan(0.22);
      expect(found[0].y).toBeLessThan(0.22);
      expect(found[0].width).toBeGreaterThan(0.45);

      // Also verify inverted dark-mode QR code (white modules on dark #090E1A card)
      const invertedGray = new Uint8Array(W * H);
      for (let i = 0; i < gray.length; i++) invertedGray[i] = 255 - gray[i];
      const foundInverted = scanQrFinderBoxesFromGrayscale(invertedGray, W, H);
      expect(foundInverted.length).toBe(1);
    });

    it('rejects collinear false-positive finder triplets (non-L-shape UI bars/receipts)', () => {
      const W = 280;
      const H = 160;
      const gray = new Uint8Array(W * H).fill(245);
      const drawFinder = (ox: number, oy: number, mod = 3) => {
        for (let my = 0; my < 7; my++) {
          for (let mx = 0; mx < 7; mx++) {
            const isBorder = mx === 0 || mx === 6 || my === 0 || my === 6;
            const isCore = mx >= 2 && mx <= 4 && my >= 2 && my <= 4;
            const val = isBorder || isCore ? 15 : 245;
            for (let py = 0; py < mod; py++) {
              for (let px = 0; px < mod; px++) {
                gray[(oy + my * mod + py) * W + (ox + mx * mod + px)] = val;
              }
            }
          }
        }
      };
      // 3 collinear patterns in a single horizontal row (must NOT be flagged as QR)
      drawFinder(20, 60, 3);
      drawFinder(110, 60, 3);
      drawFinder(200, 60, 3);

      expect(scanQrFinderBoxesFromGrayscale(gray, W, H).length).toBe(0);
    });

    it('rejects faint low-contrast circular watermarks and sparse bank-receipt regions', () => {
      const W = 240;
      const H = 240;
      const gray = new Uint8Array(W * H).fill(242);
      // Faint green-ish lotus watermark L-shape (contrast < 40) + empty white interior
      const drawFaint = (ox: number, oy: number, mod = 4) => {
        for (let my = 0; my < 7; my++) {
          for (let mx = 0; mx < 7; mx++) {
            const isBorder = mx === 0 || mx === 6 || my === 0 || my === 6;
            const isCore = mx >= 2 && mx <= 4 && my >= 2 && my <= 4;
            const val = isBorder || isCore ? 208 : 242;
            for (let py = 0; py < mod; py++) {
              for (let px = 0; px < mod; px++) {
                gray[(oy + my * mod + py) * W + (ox + mx * mod + px)] = val;
              }
            }
          }
        }
      };
      drawFaint(40, 40, 4);
      drawFaint(130, 40, 4);
      drawFaint(40, 130, 4);
      expect(scanQrFinderBoxesFromGrayscale(gray, W, H).length).toBe(0);

      // Even high-contrast L-shape corners with empty white interior (receipt table) must be rejected
      const grayEmpty = new Uint8Array(W * H).fill(245);
      const drawStrong = (ox: number, oy: number, mod = 4) => {
        for (let my = 0; my < 7; my++) {
          for (let mx = 0; mx < 7; mx++) {
            const isBorder = mx === 0 || mx === 6 || my === 0 || my === 6;
            const isCore = mx >= 2 && mx <= 4 && my >= 2 && my <= 4;
            const val = isBorder || isCore ? 20 : 245;
            for (let py = 0; py < mod; py++) {
              for (let px = 0; px < mod; px++) {
                grayEmpty[(oy + my * mod + py) * W + (ox + mx * mod + px)] = val;
              }
            }
          }
        }
      };
      drawStrong(40, 40, 4);
      drawStrong(130, 40, 4);
      drawStrong(40, 130, 4);
      expect(scanQrFinderBoxesFromGrayscale(grayEmpty, W, H).length).toBe(0);
    });

    it('deduplicates overlapping Vision + OCR boxes prioritizing Vision', () => {
      const deduped = dedupeRedactionBoxes([
        { id: 'ocr-1', x: 0.2, y: 0.2, width: 0.25, height: 0.25, mode: 'blackout', label: 'ID / CCCD', source: 'ocr' },
        { id: 'vis-1', x: 0.21, y: 0.21, width: 0.24, height: 0.24, mode: 'blackout', label: 'QR CODE', source: 'vision' },
        { id: 'ocr-2', x: 0.7, y: 0.7, width: 0.2, height: 0.08, mode: 'blackout', label: 'PHONE', source: 'ocr' },
      ]);
      expect(deduped.length).toBe(2);
      expect(deduped.some((b) => b.id === 'vis-1')).toBe(true);
      expect(deduped.some((b) => b.id === 'ocr-2')).toBe(true);
    });

    it('computes honest post-fix score when auto-boxes are removed or OCR is incomplete', () => {
      const orig = [
        { id: 'b1', x: 0.1, y: 0.1, width: 0.2, height: 0.1, mode: 'blackout' as const, label: 'ID / CCCD' },
        { id: 'b2', x: 0.1, y: 0.4, width: 0.2, height: 0.08, mode: 'blackout' as const, label: 'PHONE' },
      ];
      expect(computePostFixScore(orig, orig, 0, true)).toBe(100);
      // User deleted ID box -> score must NOT falsely report 100
      expect(computePostFixScore(orig, [orig[1]], 0, true)).toBe(78);
      // OCR did not complete -> capped at 85 even with 0 EXIF
      expect(computePostFixScore([], [], 0, false)).toBe(85);
      // Deselected box must NOT count as covered
      expect(computePostFixScore(orig, [{ ...orig[0], selected: false }, orig[1]], 0, true)).toBe(78);
    });

    it('detects API secrets, IBANs, and license plates with deterministic AI round-trip restore', () => {
      const prompt =
        'Key sk-proj-AbCdEfGhIjKlMnOpQrSt1234, IBAN DE89370400440532013000, Plate 30H-123.45. Call 0984 683 999 or 0984 683 999.';
      const ents = scanSensitiveText(prompt);
      const built = buildSanitizedOutput(prompt, ents);
      expect(built.sanitizedText).toContain('[SECRET_1]');
      expect(built.sanitizedText).toContain('[ACCOUNT_1]');
      expect(built.sanitizedText).toContain('[PLATE_1]');
      // Repeated 4-3-3 VN phone number maps to the exact same [PHONE_1] token
      expect(built.sanitizedText).toContain('Call [PHONE_1] or [PHONE_1].');
      expect(built.sanitizedText).not.toContain('sk-proj-');

      const aiReply = 'Confirmed transfer to [ACCOUNT_1] for vehicle [PLATE_1] via [PHONE_1].';
      const restored = restoreSanitizedText(aiReply, built.tokenToOriginal);
      expect(restored).toBe(
        'Confirmed transfer to DE89370400440532013000 for vehicle 30H-123.45 via 0984 683 999.'
      );
    });

    it('manages Cloud-OTA bundle version and purges local vault cleanly', async () => {
      expect(getStoredBundleHash()).toBe(CURRENT_BUNDLE_VERSION);
      localStorage.setItem('safemask_temp_key', '1');
      await purgeAllLocalVaultData();
      expect(localStorage.getItem('safemask_temp_key')).toBeNull();
    });
  });
});
