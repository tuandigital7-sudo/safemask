import React, { useEffect, useState } from 'react';
import { Check, Crown, Infinity as InfinityIcon, Info, RotateCcw, Shield, Sparkles } from 'lucide-react';
import type { BillingPlanId, EntitlementState, ToolRoute } from '../types';
import { PRICING_CONFIG } from '../config/pricing';
import { useI18n } from '../i18n/I18nContext';
import { billingService } from '../services/billing/BillingService';
import { trackEvent } from '../services/analytics';
import { triggerLightHaptic, triggerSuccessHaptic } from '../services/haptics';

interface PaywallScreenProps {
  entitlement: EntitlementState;
  onEntitlementChange: (next: EntitlementState) => void;
  onClose: () => void;
  onNavigate: (route: ToolRoute) => void;
}

/**
 * SafeMask 2.2 Commercial Paywall — Lifetime Hero Edition.
 * Spotlights the one-time $49.99 Lifetime license as the primary high-converting offer,
 * with compact Yearly & Weekly alternatives underneath and zero fake urgency/countdowns.
 */
export const PaywallScreen: React.FC<PaywallScreenProps> = ({
  entitlement,
  onEntitlementChange,
  onNavigate,
}) => {
  const { t } = useI18n();
  const [selectedPlan, setSelectedPlan] = useState<BillingPlanId>('lifetime');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [livePrices, setLivePrices] = useState<Partial<Record<BillingPlanId, string>>>({});

  useEffect(() => {
    trackEvent('paywall_view');
    billingService.getLocalizedPrices?.().then((p) => {
      if (p && Object.keys(p).length > 0) setLivePrices(p);
    });
  }, []);

  const lifetimePlan = PRICING_CONFIG.plans.find((p) => p.id === 'lifetime')!;
  const subPlans = PRICING_CONFIG.plans.filter((p) => p.id !== 'lifetime');
  const activePlanObj = PRICING_CONFIG.plans.find((p) => p.id === selectedPlan) || lifetimePlan;
  const priceOf = (planId: BillingPlanId, fallback: string) => livePrices[planId] || fallback;

  const handlePurchase = async () => {
    triggerLightHaptic();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await billingService.purchase(selectedPlan);
      if (res.status === 'purchased' && res.entitlement) {
        triggerSuccessHaptic();
        onEntitlementChange(res.entitlement);
        setFeedback(t('paywall.activated'));
      } else if (res.status === 'not_configured') {
        setFeedback(t('paywall.notConfigured'));
      } else if (res.status === 'error') {
        setFeedback(res.message || t('paywall.notConfigured'));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async () => {
    triggerLightHaptic();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await billingService.restore();
      if (res.status === 'purchased' && res.entitlement) {
        triggerSuccessHaptic();
        onEntitlementChange(res.entitlement);
        setFeedback(t('paywall.activated'));
      } else if (res.status === 'not_configured') {
        setFeedback(t('paywall.notConfigured'));
      } else {
        setFeedback(res.message || 'No active purchase found.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDevReset = async () => {
    if (billingService.resetDevMock) {
      const next = await billingService.resetDevMock();
      onEntitlementChange(next);
      setFeedback(null);
    }
  };

  const benefits = [
    'paywall.feat.watermark',
    'paywall.feat.batch',
    'paywall.feat.ocr',
    'paywall.feat.lifetimeUpdates',
  ];

  const ctaLabel =
    selectedPlan === 'lifetime'
      ? `${t('paywall.ctaLifetime')} — ${priceOf('lifetime', lifetimePlan.displayPrice)}`
      : selectedPlan === 'yearly'
      ? `${t('paywall.ctaYearly')} — ${priceOf('yearly', activePlanObj.displayPrice)}`
      : t('paywall.ctaWeekly');

  return (
    <div className="space-y-3.5 pb-6">
      {/* Compact Hero */}
      <div className="relative glass-panel rounded-3xl px-5 py-4 text-center space-y-2 overflow-hidden">
        <div className="absolute -top-12 left-1/2 -translate-x-1/2 w-52 h-52 rounded-full bg-emeraldbrand/20 blur-3xl pointer-events-none" />
        <div className="relative w-12 h-12 mx-auto rounded-2xl bg-gradient-to-br from-emeraldbrand/25 to-luminous/25 border border-luminous-bright/50 flex items-center justify-center emerald-glow">
          <Crown className="w-6 h-6 text-emeraldbrand-bright" />
        </div>
        <h2 className="relative text-xl font-black text-white tracking-tight">
          {t('paywall.title')}
        </h2>
        <p className="relative text-[11.5px] text-slate-300/90 max-w-xs mx-auto leading-snug">
          {t('paywall.subtitle')}
        </p>

        {/* 4 Concise Benefits inside Hero */}
        <div className="relative grid grid-cols-1 gap-1.5 text-start pt-2 w-full px-1">
          {benefits.map((key) => (
            <div key={key} className="flex items-start gap-2 text-[11.5px] font-semibold text-slate-100 leading-snug">
              <span className="w-4 h-4 mt-0.5 rounded-full bg-emeraldbrand/20 border border-emeraldbrand-bright/60 flex items-center justify-center shrink-0">
                <Check className="w-2.5 h-2.5 text-emeraldbrand-bright" strokeWidth={3} />
              </span>
              <span>{t(key)}</span>
            </div>
          ))}
        </div>
      </div>

      {/* HERO LIFETIME CARD — Primary Featured Offer */}
      <button
        type="button"
        onClick={() => {
          triggerLightHaptic();
          setSelectedPlan('lifetime');
        }}
        className={`relative w-full text-start rounded-3xl p-4 transition-all overflow-hidden ${
          selectedPlan === 'lifetime'
            ? 'glass-panel !border-2 !border-emeraldbrand-bright shadow-[0_0_28px_rgba(0,229,153,0.38)] scale-[1.01]'
            : 'titanium-card border border-luminous-bright/35 hover:border-emeraldbrand/60'
        }`}
      >
        <div className="absolute -right-8 -top-8 w-28 h-28 rounded-full bg-emeraldbrand/18 blur-2xl pointer-events-none" />
        <div className="relative flex items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full btn-primary-2027 text-[10px] font-black tracking-wide">
              <Sparkles className="w-3 h-3 shrink-0" />
              <span>{t('paywall.mostPopular')}</span>
            </div>
            <div className="flex items-center gap-1.5 pt-0.5">
              <InfinityIcon className="w-4.5 h-4.5 text-emeraldbrand-bright shrink-0" />
              <span className="text-base font-black text-white">
                {t('paywall.forever')}
              </span>
            </div>
            <p className="text-[11px] font-semibold text-cyan-200/85">
              {t('paywall.lifetimeSubtitle')}
            </p>
          </div>
          <div className="text-end shrink-0">
            <div className="text-2xl font-black text-emeraldbrand-bright leading-none">
              {priceOf('lifetime', lifetimePlan.displayPrice)}
            </div>
            <div className="text-[10px] font-bold text-slate-300 mt-1">
              {t('paywall.oneTime')}
            </div>
          </div>
        </div>
      </button>

      {/* Secondary Subscription Alternatives (Compact 2-Col Row) */}
      <div className="grid grid-cols-2 gap-2.5">
        {subPlans.map((plan) => {
          const active = selectedPlan === plan.id;
          return (
            <button
              key={plan.id}
              type="button"
              onClick={() => {
                triggerLightHaptic();
                setSelectedPlan(plan.id);
              }}
              className={`text-start rounded-2xl p-3 border transition ${
                active
                  ? 'bg-emeraldbrand/15 border-emeraldbrand-bright shadow-[0_0_16px_rgba(0,229,153,0.2)]'
                  : 'titanium-card border-borderdark hover:border-luminous-bright/40'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-extrabold text-white capitalize">
                  {t(`paywall.plan.${plan.id}`)}
                </span>
                {plan.savingsPercent && (
                  <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-luminous/20 text-luminous-bright">
                    -{plan.savingsPercent}%
                  </span>
                )}
              </div>
              <div className="text-lg font-black text-white mt-1 leading-tight">
                {priceOf(plan.id, plan.displayPrice)}
              </div>
              <div className="text-[10px] text-slate-300/85 leading-snug mt-0.5">
                {t(plan.periodKey)}
              </div>
            </button>
          );
        })}
      </div>

      {/* Honest Store Billing Status */}
      {!billingService.isProductionReady && (
        <div className="flex items-start gap-2 text-[10.5px] text-amber-200/95 bg-amber-500/10 border border-amber-500/35 rounded-2xl px-3 py-2.5">
          <Info className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
          <span className="leading-snug">{t('paywall.devBanner')}</span>
        </div>
      )}

      {feedback && (
        <div className="text-xs text-emeraldbrand-bright bg-emeraldbrand/12 border border-emeraldbrand/40 rounded-xl p-2.5 text-center font-semibold">
          {feedback}
        </div>
      )}

      {/* Primary Action */}
      <div className="space-y-2">
        <button
          type="button"
          disabled={busy}
          onClick={handlePurchase}
          className="w-full py-3.5 rounded-2xl btn-primary-2027 font-black text-sm flex items-center justify-center gap-2 disabled:opacity-50 shadow-[0_10px_28px_rgba(0,229,153,0.34)]"
        >
          <Shield className="w-4 h-4 shrink-0" />
          <span>{ctaLabel}</span>
        </button>

        <div className="flex items-center justify-center flex-wrap gap-x-2.5 gap-y-1 text-[10.5px] text-slate-400 pt-0.5">
          <button
            type="button"
            disabled={busy}
            onClick={handleRestore}
            className="hover:text-white underline whitespace-nowrap"
          >
            {t('paywall.restore')}
          </button>
          <span>•</span>
          <a
            href="https://www.apple.com/legal/internet-services/itunes/dev/stdeula/"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-white underline whitespace-nowrap"
          >
            {t('settings.terms')} (EULA)
          </a>
          <span>•</span>
          <a
            href="https://safemask.tuandigital.vn/privacy/"
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('legal-privacy');
            }}
            className="hover:text-white underline whitespace-nowrap"
          >
            {t('settings.privacyPolicy')}
          </a>
        </div>

        {entitlement.isPro && entitlement.source === 'dev_mock' && (
          <button
            type="button"
            onClick={handleDevReset}
            className="w-full py-2 rounded-xl bg-graphite border border-borderdark text-xs text-slate-400 hover:text-white flex items-center justify-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {t('paywall.resetDev')}
          </button>
        )}

        <p className="text-[10px] text-center text-slate-500 leading-snug px-1">
          {t('paywall.termsNote')} Payment is charged to your Apple ID at confirmation. Subscriptions auto-renew unless cancelled at least 24 hours before the end of the current period.
        </p>
      </div>
    </div>
  );
};
