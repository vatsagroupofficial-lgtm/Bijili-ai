import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Building2,
  CheckCircle2,
  FileSearch,
  Layers,
  MapPin,
  ShieldCheck,
  TrendingUp,
  UserCheck,
} from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import { api } from '../services/api';
import type { AuthUser, PowerNotice, PublicLiveStats } from '../types';
import { HeroCircuitBackdrop, PowerMeterGauge } from './ElectricityVisuals';
import { AnimatedNumber, LivePlatformSection } from './LivePlatformSection';
import { OutageCountdown, OutageToolsSection, TodayNoticesPanel } from './PowerAlertWidgets';

interface LandingPageProps {
  user: AuthUser | null;
  ongoingOutages: PowerNotice[];
  refreshSignal: number;
  onOpenAuth: (mode?: 'login' | 'register') => void;
  onGoToPortal: () => void;
  onSelectNotice: (id: number) => void;
  onOpenNoticeBoard: () => void;
}

const CAPABILITIES = [
  {
    icon: Bot,
    span: 'lg:col-span-2',
    title: 'AI Triage & Clear Rule-Based Fallback',
    desc: 'Classifies outage, transformer, meter, and billing grievances with urgency scoring and safety flags, always explicitly labelling whether Gemini AI or deterministic rule-based fallback ran.',
  },
  {
    icon: Layers,
    span: 'lg:col-span-1',
    title: 'Community Outage Clustering',
    desc: 'Groups multiple complaints or 30-minute power-cut votes in the same Odisha locality into one actionable cluster.',
  },
  {
    icon: MapPin,
    span: 'lg:col-span-1',
    title: 'Odisha District Map & Pin Picker',
    desc: 'Exact map coordinates across Khordha, Cuttack, Puri, Sambalpur, Sundargarh, and Ganjam circles.',
  },
  {
    icon: FileSearch,
    span: 'lg:col-span-2',
    title: 'Full Multilingual Support (Odia, Hindi & English)',
    desc: 'Switch the entire UI across English, हिन्दी, and ଓଡ଼ିଆ while filing grievance text in any script with translation support.',
  },
  {
    icon: ShieldCheck,
    span: 'lg:col-span-1',
    title: 'SLA Deadlines & Escalation Audit',
    desc: 'Live SLA timers pulse before breach and escalate overdue tickets with immutable audit trails.',
  },
  {
    icon: TrendingUp,
    span: 'lg:col-span-2',
    title: 'Public Notice Board, Area Search & CSV/PDF Reports',
    desc: 'Check planned shutdowns, emergency repairs, and related area complaint counts before filing — plus export officer reports as CSV or PDF.',
  },
];

export function LandingPage({
  user,
  ongoingOutages,
  refreshSignal,
  onOpenAuth,
  onGoToPortal,
  onSelectNotice,
  onOpenNoticeBoard,
}: LandingPageProps) {
  const { t, lang, setLang, localizeDigits, setLocalizeDigits, num } = usePreferences();
  const [heroImgOk, setHeroImgOk] = useState(true);
  const [engineerImgOk, setEngineerImgOk] = useState(true);
  const [meterImgOk, setMeterImgOk] = useState(true);
  const [miniStats, setMiniStats] = useState<PublicLiveStats | null>(null);

  useEffect(() => {
    api
      .publicLiveStats()
      .then((res) => setMiniStats(res))
      .catch(() => {});
  }, [refreshSignal]);

  return (
    <div>
      {/* Hero Section with Circuit Backdrop, Mini Live Stats Strip, Power Meter & Today Notices */}
      <section className="relative bg-[#071124] text-white overflow-hidden border-b border-slate-800">
        {heroImgOk && (
          <img
            src="/src/assets/images/hero_odisha_grid_1796547723613.jpg"
            alt="Odisha electricity transmission substation infrastructure at dusk"
            referrerPolicy="no-referrer"
            onError={() => setHeroImgOk(false)}
            className="absolute inset-0 w-full h-full object-cover opacity-20"
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(100deg, rgba(7,17,36,0.97) 0%, rgba(11,26,56,0.92) 55%, rgba(7,17,36,0.96) 100%)',
          }}
        />
        <HeroCircuitBackdrop />

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 space-y-6 pt-2">
            <p className="text-xs font-semibold text-blue-300 tracking-wide">{t('heroKicker')}</p>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.1] font-display text-balance">
              {t('heroTitle')}
            </h1>
            <p className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-2xl">{t('heroSubhead')}</p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              {user ? (
                <button
                  type="button"
                  onClick={onGoToPortal}
                  className="cta-electric inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-500 transition-all cursor-pointer"
                >
                  <span>{t('btnOpenWorkspace')}</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenAuth('register')}
                    className="cta-electric inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-500 transition-all cursor-pointer"
                  >
                    <span>{t('heroCtaPrimary')}</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenAuth('login')}
                    className="cta-amber inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-slate-100 bg-white/10 border border-white/20 rounded-lg hover:bg-white/15 transition-all cursor-pointer"
                  >
                    <span>{t('heroCtaSecondary')}</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={onOpenNoticeBoard}
                className="inline-flex items-center gap-2 px-4 py-3 text-sm font-medium text-blue-200 hover:text-white transition-colors cursor-pointer"
              >
                <span>{t('heroCtaNotices')}</span>
              </button>
            </div>

            {/* Live Mini Stats Strip + Power Meter Gauge */}
            <div className="pt-4 border-t border-white/10 grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
              <div className="sm:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <p className="font-mono-num text-xl font-bold text-white">
                    <AnimatedNumber value={miniStats?.totalComplaints ?? 0} />
                  </p>
                  <p className="text-slate-400">{t('heroStatTotal')}</p>
                </div>
                <div>
                  <p className="font-mono-num text-xl font-bold text-emerald-400">
                    <AnimatedNumber value={miniStats?.resolvedToday ?? 0} />
                  </p>
                  <p className="text-slate-400">{t('heroStatResolvedToday')}</p>
                </div>
                <div>
                  <p className="font-mono-num text-xl font-bold text-amber-300">
                    <AnimatedNumber value={miniStats?.activeComplaints ?? 0} />
                  </p>
                  <p className="text-slate-400">{t('heroStatActiveNow')}</p>
                </div>
                <div>
                  <p className="font-mono-num text-xl font-bold text-blue-300">
                    <AnimatedNumber value={miniStats?.resolutionRatePct ?? 0} suffix="%" />
                  </p>
                  <p className="text-slate-400">{t('heroStatRate')}</p>
                </div>
              </div>

              <div className="sm:col-span-4">
                <PowerMeterGauge
                  percentage={miniStats?.resolutionRatePct ?? 0}
                  label={t('heroMeterLabel')}
                  sourceNote={t('heroMeterSource')}
                />
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            <TodayNoticesPanel
              onSelectNotice={onSelectNotice}
              onOpenNoticeBoard={onOpenNoticeBoard}
              refreshSignal={refreshSignal}
            />
          </div>
        </div>
      </section>

      <OutageCountdown ongoing={ongoingOutages} onSelectNotice={onSelectNotice} />

      <OutageToolsSection
        onSelectNotice={onSelectNotice}
        onOpenNoticeBoard={onOpenNoticeBoard}
        refreshSignal={refreshSignal}
      />

      <LivePlatformSection />

      {/* About Section */}
      <section className="bg-white dark:bg-[#0B1220] border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 space-y-4">
            <p className="text-xs font-semibold text-blue-600 dark:text-blue-400">{t('aboutKicker')}</p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white font-display">
              {t('aboutTitle')}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{t('aboutBody')}</p>
            <ul className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300 pt-1">
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>AI classification paired with transparent rule-based fallback analysis — never opaque or mislabeled.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>Photo evidence and field engineer inspection notes stored securely on every complaint timeline.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>Consumers can reopen unresolved issues or submit post-resolution satisfaction ratings.</span>
              </li>
            </ul>
          </div>

          <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#111A2E]">
              {engineerImgOk ? (
                <img
                  src="/src/assets/images/field_engineer_inspection_1796547722191.jpg"
                  alt="Field electricity engineer inspecting substation equipment"
                  referrerPolicy="no-referrer"
                  onError={() => setEngineerImgOk(false)}
                  className="w-full h-56 object-cover"
                />
              ) : (
                <div className="h-56 flex items-center justify-center text-xs text-slate-500 p-4">
                  Field Inspection &amp; Transformer Repair Unit
                </div>
              )}
              <div className="p-3 bg-white dark:bg-[#111A2E] border-t border-slate-200 dark:border-slate-800">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">Field Engineer Triage</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">District routing &amp; proof of restoration</p>
              </div>
            </div>

            <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#111A2E]">
              {meterImgOk ? (
                <img
                  src="/src/assets/images/smart_meter_residential_1796547724074.jpg"
                  alt="Residential digital smart electricity meter inspection"
                  referrerPolicy="no-referrer"
                  onError={() => setMeterImgOk(false)}
                  className="w-full h-56 object-cover"
                />
              ) : (
                <div className="h-56 flex items-center justify-center text-xs text-slate-500 p-4">
                  Digital Smart Metering &amp; Billing Diagnostics
                </div>
              )}
              <div className="p-3 bg-white dark:bg-[#111A2E] border-t border-slate-200 dark:border-slate-800">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">Meter &amp; Billing Clarity</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Fast resolution for tariff &amp; meter faults</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Bento Capabilities Grid */}
      <section id="features" className="bg-slate-50 dark:bg-[#0B1220] border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-semibold text-blue-600 dark:text-blue-400 mb-1.5">{t('capKicker')}</p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white font-display">
              {t('capTitle')}
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {CAPABILITIES.map((cap) => {
              const Icon = cap.icon;
              return (
                <div
                  key={cap.title}
                  className={`${cap.span} p-6 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-2.5 transition-transform hover:-translate-y-px`}
                >
                  <Icon className="w-5 h-5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                  <h3 className="text-base font-bold text-slate-950 dark:text-slate-100">{cap.title}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{cap.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Workflow Section with Animated Energy-Line Connector */}
      <section id="workflow" className="bg-white dark:bg-[#0B1220] border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-semibold text-blue-600 dark:text-blue-400 mb-1.5">{t('workflowKicker')}</p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white font-display">
              {t('workflowTitle')}
            </h2>
          </div>

          <div className="relative">
            {/* Animated Energy Connector Line (Desktop) */}
            <div
              className="hidden lg:block absolute top-10 left-12 right-12 h-0.5 bg-slate-200 dark:bg-slate-800 overflow-hidden"
              aria-hidden="true"
            >
              <div className="h-full w-1/4 bg-gradient-to-r from-blue-500 via-amber-400 to-blue-500 energy-flow-bar" />
            </div>

            <div className="relative grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {[
                {
                  step: '01',
                  title: 'Check Area & Lodge',
                  body: 'Search your locality notice first, or pin your location on the Odisha map and upload a photo.',
                },
                {
                  step: '02',
                  title: 'AI Triage & Clustering',
                  body: 'Gemini AI (or labelled rule-based fallback) detects language, urgency, safety risks, and similar area reports.',
                },
                {
                  step: '03',
                  title: 'Officer Dispatch & SLA',
                  body: 'Auto-routed to the circle Junior Engineer with ticking SLA countdowns and field inspection logging.',
                },
                {
                  step: '04',
                  title: 'Resolution & Feedback',
                  body: 'Receive status notifications, inspect restoration proof, rate the resolution 1–5, or reopen if unresolved.',
                },
              ].map((item) => (
                <div
                  key={item.step}
                  className="p-5 rounded-xl bg-slate-50 dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-2"
                >
                  <span className="font-mono-num text-xs font-bold text-blue-600 dark:text-blue-400">
                    {num(item.step)}.
                  </span>
                  <h3 className="text-sm font-bold text-slate-950 dark:text-slate-100">{item.title}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{item.body}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Consumer vs Department Benefits + Honest Trust Strip */}
      <section className="bg-slate-50 dark:bg-[#0B1220] border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 space-y-8">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold text-blue-600 dark:text-blue-400 mb-1.5">{t('benefitsKicker')}</p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white font-display">
              {t('benefitsTitle')}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-6 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400">
                <UserCheck className="w-5 h-5" aria-hidden="true" />
                <h3 className="text-base font-bold text-slate-950 dark:text-white">{t('benefitsConsumerTitle')}</h3>
              </div>
              <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
                <li>· Check planned maintenance &amp; live restoration countdowns before lodging duplicate complaints.</li>
                <li>· Submit issues in English, हिन्दी, or ଓଡ଼ିଆ with exact map pin and photo evidence.</li>
                <li>· Receive status updates, reopen unresolved tickets, and submit post-repair ratings.</li>
              </ul>
            </div>

            <div className="p-6 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
                <Building2 className="w-5 h-5" aria-hidden="true" />
                <h3 className="text-base font-bold text-slate-950 dark:text-white">{t('benefitsDeptTitle')}</h3>
              </div>
              <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
                <li>· Auto-route tickets by district &amp; category with pulsing SLA escalation timers.</li>
                <li>· Merge duplicate tickets into locality clusters and publish live power notices via SSE.</li>
                <li>· Export clean CSV and PDF operational reports with full activity audit trails.</li>
              </ul>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 text-center">
            {t('trustBannerNote')}
          </div>
        </div>
      </section>

      {/* Bottom CTA */}
      <section className="bg-[#071124] text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <h2 className="text-2xl font-bold font-display">Ready to explore BijliAI?</h2>
            <p className="text-sm text-slate-300">
              Sign in as a Demo Consumer, Field Officer, or Administrator to test live triage, cluster workflows, and notice publishing.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {user ? (
              <button
                type="button"
                onClick={onGoToPortal}
                className="cta-electric px-5 py-3 text-sm font-semibold bg-blue-600 rounded-lg hover:bg-blue-500 cursor-pointer"
              >
                {t('btnOpenWorkspace')}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onOpenAuth('register')}
                  className="cta-electric px-5 py-3 text-sm font-semibold bg-blue-600 rounded-lg hover:bg-blue-500 cursor-pointer"
                >
                  {t('btnRegister')}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('login')}
                  className="cta-amber px-5 py-3 text-sm font-semibold bg-white/10 border border-white/20 rounded-lg hover:bg-white/15 cursor-pointer"
                >
                  {t('btnOfficerLogin')}
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      <footer className="bg-slate-950 text-slate-400 border-t border-slate-900">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 text-xs">
          <div className="space-y-1">
            <p className="font-semibold text-slate-200">
              {t('brandName')} · {t('tagline')}
            </p>
            <p className="text-slate-500">
              Demo credentials: consumer@bijliai.demo / Demo@1234 · officer@bijliai.demo / Officer@1234
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              {(['en', 'hi', 'or'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLang(code)}
                  className={`px-2 py-1 rounded text-xs cursor-pointer ${
                    lang === code ? 'bg-blue-600 text-white font-semibold' : 'hover:text-white'
                  }`}
                >
                  {code === 'en' ? 'English' : code === 'hi' ? 'हिन्दी' : 'ଓଡ଼ିଆ'}
                </button>
              ))}
            </div>
            {lang !== 'en' && (
              <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-300">
                <input
                  type="checkbox"
                  checked={localizeDigits}
                  onChange={(e) => setLocalizeDigits(e.target.checked)}
                />
                <span>{t('digitsRegional')}</span>
              </label>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
