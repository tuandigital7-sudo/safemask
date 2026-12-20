import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { SafeMaskLogo } from './Logo';
import { useI18n } from '../i18n/I18nContext';
import { trackEvent } from '../services/analytics';
import { triggerLightHaptic, triggerSuccessHaptic } from '../services/haptics';

interface OnboardingProps {
  onComplete: () => void;
}

export const Onboarding: React.FC<OnboardingProps> = ({ onComplete }) => {
  const { t, lang, setLang } = useI18n();
  const [step, setStep] = useState(0);

  const slides = [
    {
      art: '/art/hero-score.webp',
      badge: '2027 PRIVACY SHIELD',
      title: t('onboarding.step1.title'),
      desc: t('onboarding.step1.desc'),
    },
    {
      art: '/art/card-image.webp',
      badge: 'LOUPE 2.5× • MAGIC BRUSH',
      title: t('onboarding.step2.title'),
      desc: t('onboarding.step2.desc'),
    },
    {
      art: '/art/card-ocr.webp',
      badge: '100% ON-DEVICE VAULT',
      title: t('onboarding.step3.title'),
      desc: t('onboarding.step3.desc'),
    },
  ];

  const finish = () => {
    triggerSuccessHaptic();
    trackEvent('onboarding_complete', { lang });
    onComplete();
  };

  const current = slides[step];

  return (
    <div className="h-[100dvh] overflow-hidden bg-obsidian text-slate-100 flex flex-col justify-between px-6 py-6 safe-top safe-bottom max-w-md mx-auto relative">
      {/* Subtle 2027 Ambient Aura */}
      <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-80 h-80 rounded-full bg-luminous/15 blur-3xl pointer-events-none" />

      {/* Top Bar */}
      <div className="relative z-10 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <SafeMaskLogo size={34} />
          <div className="flex items-baseline gap-1.5">
            <span className="font-extrabold tracking-tight text-lg text-white">{t('app.name')}</span>
            <span className="text-[10px] font-black text-emeraldbrand-bright">2.0</span>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              triggerLightHaptic();
              setLang(lang === 'vi' ? 'en' : 'vi');
            }}
            className="text-xs font-bold px-3 py-1 rounded-full titanium-card text-slate-200 hover:border-emeraldbrand/60 transition"
          >
            {lang === 'vi' ? 'EN' : 'VI'}
          </button>
          <button
            type="button"
            onClick={finish}
            className="text-sm font-medium text-slate-400 hover:text-white transition"
          >
            {t('onboarding.skip')}
          </button>
        </div>
      </div>

      {/* Center 3D Visual Showcase */}
      <div className="relative z-10 flex flex-col items-center text-center my-auto py-4">
        <div className="relative mb-7">
          <div className="absolute -inset-3 rounded-[44px] border border-dashed border-luminous-bright/30 orbit-ring pointer-events-none" />
          <div className="w-56 h-56 rounded-[38px] overflow-hidden glass-panel relative flex items-center justify-center emerald-glow">
            <img
              key={current.art}
              src={current.art}
              alt={current.title}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-obsidian/80 via-transparent to-transparent" />
            <span className="absolute bottom-3 px-2.5 py-0.5 rounded-full bg-obsidian/85 border border-luminous-bright/35 text-[10px] font-extrabold tracking-wider text-emeraldbrand-bright">
              {current.badge}
            </span>
          </div>
        </div>

        <h1 className="text-2xl font-extrabold tracking-tight text-white mb-2.5 leading-tight">
          {current.title}
        </h1>
        <p className="text-sm text-slate-300/90 leading-relaxed max-w-xs">
          {current.desc}
        </p>

        {/* Progress Dots */}
        <div className="flex items-center gap-2 mt-7">
          {slides.map((_, idx) => (
            <button
              key={idx}
              type="button"
              aria-label={`Slide ${idx + 1}`}
              onClick={() => {
                triggerLightHaptic();
                setStep(idx);
              }}
              className={`h-2 rounded-full transition-all duration-300 ${
                idx === step
                  ? 'w-9 bg-gradient-to-r from-emeraldbrand to-luminous-bright shadow-[0_0_12px_rgba(0,229,153,0.6)]'
                  : 'w-2 bg-borderdark'
              }`}
            />
          ))}
        </div>
      </div>

      {/* Bottom Dual-Spectrum CTA */}
      <div className="relative z-10 space-y-3">
        {step < slides.length - 1 ? (
          <button
            type="button"
            onClick={() => {
              triggerLightHaptic();
              setStep((s) => s + 1);
            }}
            className="w-full py-3.5 rounded-2xl btn-primary-2027 font-extrabold text-base flex items-center justify-center gap-2 transition active:scale-[0.99]"
          >
            <span>{t('onboarding.next')}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={finish}
            className="w-full py-3.5 rounded-2xl btn-primary-2027 font-extrabold text-base flex items-center justify-center gap-2 transition active:scale-[0.99]"
          >
            <span>{t('onboarding.start')}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};
