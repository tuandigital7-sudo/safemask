import { Capacitor } from '@capacitor/core';
import { NativePurchases, PURCHASE_TYPE } from '@capgo/native-purchases';
import type { BillingPlanId, EntitlementState } from '../../types';
import { PRICING_CONFIG } from '../../config/pricing';
import { trackEvent } from '../analytics';

export interface PurchaseResult {
  status: 'purchased' | 'cancelled' | 'not_configured' | 'error';
  entitlement?: EntitlementState;
  message?: string;
}

export interface BillingAdapter {
  readonly name: string;
  readonly isProductionReady: boolean;
  getEntitlement(): Promise<EntitlementState>;
  getLocalizedPrices?(): Promise<Partial<Record<BillingPlanId, string>>>;
  purchase(planId: BillingPlanId): Promise<PurchaseResult>;
  restore(): Promise<PurchaseResult>;
  resetDevMock?(): Promise<EntitlementState>;
}

const DEV_STORAGE_KEY = 'safemask_dev_entitlement_v1';

class DevMockBillingAdapter implements BillingAdapter {
  readonly name = 'DevMockBillingAdapter';
  readonly isProductionReady = false;

  async getEntitlement(): Promise<EntitlementState> {
    try {
      const raw = localStorage.getItem(DEV_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as EntitlementState;
        return { ...parsed, isProductionVerified: false };
      }
    } catch {
      // ignore
    }
    return {
      isPro: false,
      activePlan: null,
      source: 'none',
      isProductionVerified: false,
    };
  }

  async purchase(planId: BillingPlanId): Promise<PurchaseResult> {
    const plan = PRICING_CONFIG.plans.find((p) => p.id === planId);
    if (!plan) return { status: 'error', message: 'Invalid plan ID' };
    const entitlement: EntitlementState = {
      isPro: true,
      activePlan: planId,
      source: 'dev_mock',
      isProductionVerified: false,
    };
    try {
      localStorage.setItem(DEV_STORAGE_KEY, JSON.stringify(entitlement));
    } catch {
      // ignore
    }
    trackEvent('pro_conversion', { plan: planId, platform: 'dev_mock', success: true });
    return { status: 'purchased', entitlement, message: 'DEV_MOCK_ACTIVE' };
  }

  async restore(): Promise<PurchaseResult> {
    const entitlement = await this.getEntitlement();
    trackEvent('restore_purchases', { success: entitlement.isPro, platform: 'dev_mock' });
    return {
      status: entitlement.isPro ? 'purchased' : 'cancelled',
      entitlement,
      message: entitlement.isPro ? 'DEV_MOCK_RESTORED' : 'NO_PURCHASE_FOUND',
    };
  }

  async resetDevMock(): Promise<EntitlementState> {
    try {
      localStorage.removeItem(DEV_STORAGE_KEY);
    } catch {
      // ignore
    }
    return {
      isPro: false,
      activePlan: null,
      source: 'none',
      isProductionVerified: false,
    };
  }
}

/**
 * Direct StoreKit 2 (iOS) & Google Play Billing (Android) adapter via `@capgo/native-purchases`.
 * Zero third-party backend required. Gracefully returns `not_configured` if store IAP product IDs
 * have not yet been published in App Store Connect / Google Play Console.
 */
class CapacitorNativePurchasesAdapter implements BillingAdapter {
  readonly name: string;
  readonly isProductionReady = true;
  private readonly platform: 'ios' | 'android';

  constructor(platform: 'ios' | 'android') {
    this.platform = platform;
    this.name = platform === 'ios' ? 'StoreKit2Adapter' : 'PlayBillingAdapter';
  }

  private getProductId(planId: BillingPlanId): string | null {
    const plan = PRICING_CONFIG.plans.find((p) => p.id === planId);
    if (!plan) return null;
    return this.platform === 'ios' ? plan.storeProductId.ios : plan.storeProductId.android;
  }

  private matchPlanId(productIdentifier: string): BillingPlanId | null {
    for (const p of PRICING_CONFIG.plans) {
      if (p.storeProductId.ios === productIdentifier || p.storeProductId.android === productIdentifier) {
        return p.id;
      }
    }
    return null;
  }

  async getLocalizedPrices(): Promise<Partial<Record<BillingPlanId, string>>> {
    const out: Partial<Record<BillingPlanId, string>> = {};
    try {
      const supported = await NativePurchases.isBillingSupported();
      if (!supported.isBillingSupported) return out;
      const inappIds = PRICING_CONFIG.plans
        .filter((p) => p.id === 'lifetime')
        .map((p) => (this.platform === 'ios' ? p.storeProductId.ios : p.storeProductId.android));
      const subIds = PRICING_CONFIG.plans
        .filter((p) => p.id !== 'lifetime')
        .map((p) => (this.platform === 'ios' ? p.storeProductId.ios : p.storeProductId.android));

      const [inappRes, subRes] = await Promise.all([
        NativePurchases.getProducts({ productIdentifiers: inappIds, productType: PURCHASE_TYPE.INAPP }).catch(() => ({ products: [] })),
        NativePurchases.getProducts({ productIdentifiers: subIds, productType: PURCHASE_TYPE.SUBS }).catch(() => ({ products: [] })),
      ]);

      for (const prod of [...(inappRes.products || []), ...(subRes.products || [])]) {
        const planId = this.matchPlanId(prod.identifier);
        if (planId && prod.priceString) out[planId] = prod.priceString;
      }
    } catch {
      // keep fallback displayPrice
    }
    return out;
  }

  async getEntitlement(): Promise<EntitlementState> {
    try {
      const supported = await NativePurchases.isBillingSupported();
      if (!supported.isBillingSupported) {
        return { isPro: false, activePlan: null, source: 'none', isProductionVerified: false };
      }
      const { purchases } = await NativePurchases.getPurchases();
      const matched = (purchases || [])
        .map((tx) => this.matchPlanId(tx.productIdentifier))
        .filter((x): x is BillingPlanId => x !== null);

      if (matched.length > 0) {
        const best: BillingPlanId = matched.includes('lifetime')
          ? 'lifetime'
          : matched.includes('yearly')
          ? 'yearly'
          : 'weekly';
        return {
          isPro: true,
          activePlan: best,
          source: this.platform === 'ios' ? 'storekit' : 'play_billing',
          isProductionVerified: true,
        };
      }
    } catch {
      // ignore if store unreachable / offline
    }
    return { isPro: false, activePlan: null, source: 'none', isProductionVerified: false };
  }

  async purchase(planId: BillingPlanId): Promise<PurchaseResult> {
    const productIdentifier = this.getProductId(planId);
    if (!productIdentifier) return { status: 'error', message: 'Invalid plan ID' };

    try {
      const supported = await NativePurchases.isBillingSupported();
      if (!supported.isBillingSupported) {
        return { status: 'not_configured', message: 'BILLING_UNSUPPORTED' };
      }
      const productType = planId === 'lifetime' ? PURCHASE_TYPE.INAPP : PURCHASE_TYPE.SUBS;
      const tx = await NativePurchases.purchaseProduct({
        productIdentifier,
        productType,
        autoAcknowledgePurchases: true,
      });

      if (tx && tx.transactionId) {
        const entitlement: EntitlementState = {
          isPro: true,
          activePlan: planId,
          source: this.platform === 'ios' ? 'storekit' : 'play_billing',
          isProductionVerified: true,
        };
        trackEvent('pro_conversion', { plan: planId, platform: this.platform, success: true });
        return { status: 'purchased', entitlement };
      }
      return { status: 'cancelled' };
    } catch (err) {
      const msg = String((err as { message?: string })?.message || '').toLowerCase();
      if (msg.includes('cancel') || msg.includes('user')) {
        return { status: 'cancelled' };
      }
      if (msg.includes('not found') || msg.includes('invalid product') || msg.includes('unavailable')) {
        return { status: 'not_configured', message: 'IAP_PRODUCT_PENDING_STORE_SETUP' };
      }
      return { status: 'error', message: String((err as { message?: string })?.message || 'Purchase failed') };
    }
  }

  async restore(): Promise<PurchaseResult> {
    try {
      await NativePurchases.restorePurchases();
      const entitlement = await this.getEntitlement();
      trackEvent('restore_purchases', { success: entitlement.isPro, platform: this.platform });
      return {
        status: entitlement.isPro ? 'purchased' : 'cancelled',
        entitlement,
      };
    } catch {
      return { status: 'not_configured', message: 'IAP_RESTORE_UNAVAILABLE' };
    }
  }
}

class WebBillingPlaceholderAdapter implements BillingAdapter {
  readonly name = 'WebBillingAdapter (Awaiting Store Checkout)';
  readonly isProductionReady = false;

  async getEntitlement(): Promise<EntitlementState> {
    return { isPro: false, activePlan: null, source: 'none', isProductionVerified: false };
  }

  async purchase(_planId: BillingPlanId): Promise<PurchaseResult> {
    return { status: 'not_configured', message: 'STORE_BILLING_REQUIRED' };
  }

  async restore(): Promise<PurchaseResult> {
    trackEvent('restore_purchases', { success: false, platform: 'web' });
    return { status: 'not_configured', message: 'STORE_BILLING_REQUIRED' };
  }
}

export function createBillingAdapter(): BillingAdapter {
  const isDev = import.meta.env.DEV || import.meta.env.MODE === 'test';
  if (isDev) return new DevMockBillingAdapter();
  const platform = Capacitor.getPlatform();
  if (platform === 'ios' || platform === 'android') {
    return new CapacitorNativePurchasesAdapter(platform);
  }
  return new WebBillingPlaceholderAdapter();
}

export const billingService: BillingAdapter = createBillingAdapter();
