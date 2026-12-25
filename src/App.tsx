import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  Crown,
  Globe,
  Home,
  Settings,
  Download,
  X,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { EntitlementState, MainTab, RedactionBox, ToolRoute } from './types';
import { useI18n } from './i18n/I18nContext';
import { SUPPORTED_LANGUAGES, getLanguageMeta } from './i18n/languages';
import { SafeMaskLogo } from './components/Logo';
import { LaunchSplash } from './components/LaunchSplash';
import { Onboarding } from './components/Onboarding';
import { HomeScreen } from './screens/HomeScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { ImageShieldScreen } from './screens/ImageShieldScreen';
import { TextSanitizerScreen } from './screens/TextSanitizerScreen';
import { MetadataCleanerScreen } from './screens/MetadataCleanerScreen';
import { BatchShieldScreen } from './screens/BatchShieldScreen';
import { PaywallScreen } from './screens/PaywallScreen';
import { LegalScreen } from './screens/LegalScreen';

const SmartOcrScreen = lazy(() =>
  import('./screens/SmartOcrScreen').then((m) => ({ default: m.SmartOcrScreen }))
);
const PdfShieldScreen = lazy(() =>
  import('./screens/PdfShieldScreen').then((m) => ({ default: m.PdfShieldScreen }))
);
const PrivacyCheckScreen = lazy(() =>
  import('./screens/PrivacyCheckScreen').then((m) => ({ default: m.PrivacyCheckScreen }))
);
const PrivacyScoreScreen = lazy(() =>
  import('./screens/PrivacyScoreScreen').then((m) => ({ default: m.PrivacyScoreScreen }))
);
import { billingService } from './services/billing/BillingService';
import { ENABLE_STORE_PAYWALL } from './config/pricing';
import { trackEvent } from './services/analytics';
import { getFavoriteTools, toggleFavoriteTool } from './services/history';
import { checkAndApplyCloudOta } from './services/otaService';
import { triggerLightHaptic } from './services/haptics';

const ONBOARDING_KEY = 'safemask_onboarding_done_v1';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const App: React.FC = () => {
  const { t, lang, setLang } = useI18n();
  const [showSplash, setShowSplash] = useState(true);
  const [showLangSheet, setShowLangSheet] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => {
    try {
      return localStorage.getItem(ONBOARDING_KEY) !== 'true';
    } catch {
      return false;
    }
  });

  const [tab, setTab] = useState<MainTab>('home');
  const [route, setRoute] = useState<ToolRoute>('home');
  const [favorites, setFavorites] = useState<ToolRoute[]>(() => getFavoriteTools());
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [handoff, setHandoff] = useState<{
    token: number;
    route: ToolRoute;
    file?: File;
    imgEl?: HTMLImageElement;
    boxes?: RedactionBox[];
  } | null>(null);

  const [entitlement, setEntitlement] = useState<EntitlementState>({
    isPro: !ENABLE_STORE_PAYWALL,
    activePlan: null,
    source: 'none',
    isProductionVerified: false,
  });

  useEffect(() => {
    trackEvent('app_open', { lang, platform: Capacitor.getPlatform() });
    if (ENABLE_STORE_PAYWALL) {
      billingService.getEntitlement().then(setEntitlement);
    }

    if (Capacitor.isNativePlatform()) {
      StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
      StatusBar.setBackgroundColor({ color: '#050811' }).catch(() => {});
    }

    checkAndApplyCloudOta().catch(() => {});

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  const completeOnboarding = () => {
    try {
      localStorage.setItem(ONBOARDING_KEY, 'true');
    } catch {
      // ignore
    }
    setShowOnboarding(false);
  };

  const openTool = (next: ToolRoute) => {
    setHandoff(null);
    setRoute(next);
    if (next !== 'home') {
      trackEvent('feature_usage', { tool: next });
    }
  };

  const openToolWithFile = (next: ToolRoute, file: File) => {
    setHandoff({ token: Date.now() + Math.random(), route: next, file });
    setRoute(next);
    trackEvent('feature_usage', { tool: next, source: 'one_tap' });
  };

  const openImageShieldWithState = (
    file: File | null,
    imgEl: HTMLImageElement,
    boxes: RedactionBox[]
  ) => {
    setHandoff({
      token: Date.now() + Math.random(),
      route: 'image-shield',
      file: file || undefined,
      imgEl,
      boxes,
    });
    setRoute('image-shield');
    trackEvent('feature_usage', { tool: 'image-shield', source: 'score_handoff' });
  };

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    setInstallPrompt(null);
  };

  if (showSplash) {
    return <LaunchSplash onDone={() => setShowSplash(false)} />;
  }

  if (showOnboarding) {
    return <Onboarding onComplete={completeOnboarding} />;
  }

  const isSubScreen = route !== 'home';

  const getHeaderTitle = (): string => {
    switch (route) {
      case 'image-shield':
        return t('image.title');
      case 'smart-ocr':
        return t('ocr.title');
      case 'text-sanitizer':
        return t('text.title');
      case 'pdf-shield':
        return t('pdf.title');
      case 'metadata-cleaner':
        return t('meta.title');
      case 'batch-shield':
        return t('batch.title');
      case 'privacy-check':
        return t('check.title');
      case 'privacy-score':
        return t('score.title');
      case 'watermark':
        return t('watermark.title');
      case 'paywall':
        return t('paywall.title');
      case 'legal-privacy':
        return t('settings.privacyPolicy');
      case 'legal-terms':
        return t('settings.terms');
      default:
        return t('app.name');
    }
  };

  return (
    <div className="h-[100dvh] w-full bg-obsidian text-slate-100 flex flex-col max-w-lg mx-auto relative overflow-hidden">
      {/* Top App Bar (2027 Luminous Midnight Titanium) */}
      <header className="shrink-0 z-30 bg-obsidian/90 backdrop-blur-xl border-b border-borderdark/70 px-4 py-2.5 safe-top flex items-center justify-between">
        {isSubScreen ? (
          <button
            type="button"
            onClick={() => {
              triggerLightHaptic();
              setRoute('home');
            }}
            className="inline-flex items-center gap-2 text-sm font-bold text-slate-100 hover:text-white"
          >
            <ArrowLeft className="w-5 h-5 text-emeraldbrand-bright rtl:rotate-180" />
            <span className="truncate max-w-[230px]">{getHeaderTitle()}</span>
          </button>
        ) : (
          <div className="flex items-center gap-2.5">
            <SafeMaskLogo size={32} />
            <span className="font-extrabold tracking-tight text-lg text-white">
              {t('app.name')}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-emeraldbrand/15 border border-luminous-bright/35 text-[10px] font-black text-emeraldbrand-bright tracking-wider">
              2.2
            </span>
          </div>
        )}

        <div className="flex items-center gap-2">
          {installPrompt && !isSubScreen && (
            <button
              type="button"
              onClick={handleInstallPwa}
              className="px-2.5 py-1 rounded-full bg-surface border border-emeraldbrand/50 text-[11px] font-bold text-emeraldbrand-bright inline-flex items-center gap-1"
            >
              <Download className="w-3 h-3" />
              PWA
            </button>
          )}
          {ENABLE_STORE_PAYWALL && route !== 'paywall' && (
            <button
              type="button"
              onClick={() => openTool('paywall')}
              className={`px-2.5 py-1 rounded-full text-xs font-bold inline-flex items-center gap-1 transition ${
                entitlement.isPro
                  ? 'bg-emeraldbrand/20 text-emeraldbrand-bright border border-emeraldbrand/50'
                  : 'bg-surface text-emeraldbrand-bright border border-borderdark hover:border-emeraldbrand/60'
              }`}
            >
              <Crown className="w-3.5 h-3.5" />
              <span>{t('nav.pro')}</span>
            </button>
          )}
          {!isSubScreen && (
            <>
              <button
                type="button"
                aria-label={t('settings.language')}
                onClick={() => {
                  triggerLightHaptic();
                  setShowLangSheet(true);
                }}
                className="px-2.5 py-1.5 rounded-xl bg-surface border border-borderdark text-slate-200 hover:border-luminous-bright/60 inline-flex items-center gap-1 text-xs font-extrabold transition"
              >
                <Globe className="w-3.5 h-3.5 text-emeraldbrand-bright" />
                <span>{getLanguageMeta(lang).isoBadge}</span>
              </button>
              <button
                type="button"
                aria-label={t('nav.settings')}
                onClick={() => {
                  setRoute('home');
                  setTab('settings');
                }}
                className="p-2 rounded-xl bg-surface border border-borderdark text-slate-300 hover:text-white"
              >
                <Settings className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <main
        className={`flex-1 min-h-0 px-4 pt-2.5 ${
          route === 'home' && tab === 'home'
            ? 'pb-2 overflow-hidden flex flex-col'
            : isSubScreen
            ? 'pb-24 overflow-y-auto'
            : 'pb-4 overflow-y-auto'
        }`}
      >
        {route === 'home' && tab === 'home' && (
          <HomeScreen
            onOpenTool={openTool}
            onOneTapPickFile={openToolWithFile}
            favorites={favorites}
            onToggleFavorite={(tool) => setFavorites(toggleFavoriteTool(tool))}
          />
        )}
        {route === 'home' && tab === 'history' && <HistoryScreen onOpenTool={openTool} />}
        {route === 'home' && tab === 'settings' && (
          <SettingsScreen entitlement={entitlement} onNavigate={openTool} />
        )}

        {route === 'image-shield' && (
          <ImageShieldScreen
            isPro={entitlement.isPro}
            onOpenPaywall={() => openTool('paywall')}
            incomingToken={handoff?.route === 'image-shield' ? handoff.token : undefined}
            incomingFile={handoff?.route === 'image-shield' ? handoff.file : undefined}
            incomingImgEl={handoff?.route === 'image-shield' ? handoff.imgEl : undefined}
            incomingBoxes={handoff?.route === 'image-shield' ? handoff.boxes : undefined}
          />
        )}
        {route === 'watermark' && (
          <ImageShieldScreen
            initialWatermarkOpen
            isPro={entitlement.isPro}
            onOpenPaywall={() => openTool('paywall')}
          />
        )}
        <Suspense
          fallback={
            <div className="py-12 text-center text-xs text-slate-400 animate-pulse">
              {t('common.loading')}
            </div>
          }
        >
          {route === 'smart-ocr' && (
            <SmartOcrScreen
              isPro={entitlement.isPro}
              incomingToken={handoff?.route === 'smart-ocr' ? handoff.token : undefined}
              incomingFile={handoff?.route === 'smart-ocr' ? handoff.file : undefined}
            />
          )}
          {route === 'text-sanitizer' && <TextSanitizerScreen />}
          {route === 'pdf-shield' && (
            <PdfShieldScreen isPro={entitlement.isPro} onOpenPaywall={() => openTool('paywall')} />
          )}
          {route === 'metadata-cleaner' && (
            <MetadataCleanerScreen
              incomingToken={handoff?.route === 'metadata-cleaner' ? handoff.token : undefined}
              incomingFile={handoff?.route === 'metadata-cleaner' ? handoff.file : undefined}
            />
          )}
          {route === 'batch-shield' && (
            <BatchShieldScreen isPro={entitlement.isPro} onOpenPaywall={() => openTool('paywall')} />
          )}
          {route === 'privacy-check' && <PrivacyCheckScreen onNavigate={openTool} />}
          {route === 'privacy-score' && (
            <PrivacyScoreScreen
              isPro={entitlement.isPro}
              onOpenPaywall={() => openTool('paywall')}
              incomingToken={handoff?.route === 'privacy-score' ? handoff.token : undefined}
              incomingFile={handoff?.route === 'privacy-score' ? handoff.file : undefined}
              onEditInImageShield={openImageShieldWithState}
            />
          )}
        </Suspense>
        {route === 'paywall' && (
          <PaywallScreen
            entitlement={entitlement}
            onEntitlementChange={setEntitlement}
            onClose={() => setRoute('home')}
            onNavigate={openTool}
          />
        )}
        {route === 'legal-privacy' && <LegalScreen kind="privacy" />}
        {route === 'legal-terms' && <LegalScreen kind="terms" />}
      </main>

      {/* Floating Titanium Glass Bottom Dock (2027 Concept — Zero Scroll Fit) */}
      {!isSubScreen && (
        <nav className="shrink-0 z-30 px-4 pt-1 pb-2 safe-bottom bg-obsidian/85 backdrop-blur-xl">
          <div className="max-w-md mx-auto grid grid-cols-3 p-1 rounded-full glass-panel">
            {(
              [
                { id: 'home', label: t('nav.home'), icon: Home },
                { id: 'history', label: t('nav.history'), icon: Clock },
                { id: 'settings', label: t('nav.settings'), icon: Settings },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    triggerLightHaptic();
                    setTab(item.id);
                  }}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-full transition-all ${
                    active
                      ? 'bg-gradient-to-r from-emeraldbrand/25 to-luminous-bright/20 border border-luminous-bright/40 text-emeraldbrand-bright shadow-[0_0_16px_rgba(0,229,153,0.22)]'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" strokeWidth={active ? 2.4 : 1.9} />
                  <span className="text-[11px] font-bold truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* 1-Tap Global 10-Language Quick Switcher Sheet */}
      {showLangSheet && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-end justify-center"
          onClick={() => setShowLangSheet(false)}
        >
          <div
            className="w-full max-w-lg glass-panel rounded-t-3xl p-4 safe-bottom space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-extrabold text-white">
                <Globe className="w-4 h-4 text-emeraldbrand-bright" />
                <span>{t('settings.language')}</span>
              </div>
              <button
                type="button"
                aria-label={t('common.done')}
                onClick={() => setShowLangSheet(false)}
                className="p-1.5 rounded-full bg-surface text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {SUPPORTED_LANGUAGES.map((item) => {
                const active = lang === item.code;
                return (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => {
                      triggerLightHaptic();
                      setLang(item.code);
                      setShowLangSheet(false);
                    }}
                    className={`px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between border transition ${
                      active
                        ? 'bg-emeraldbrand/20 border-emeraldbrand-bright text-white shadow-[0_0_12px_rgba(0,229,153,0.22)]'
                        : 'bg-graphite border-borderdark text-slate-300 hover:border-luminous-bright/50'
                    }`}
                  >
                    <span className="truncate">{item.nativeLabel}</span>
                    <span
                      className={`text-[10px] font-black px-1.5 py-0.5 rounded ${
                        active ? 'bg-emeraldbrand text-obsidian' : 'bg-surface text-slate-400'
                      }`}
                    >
                      {item.isoBadge}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
