import { AlertTriangle, Bot, CheckCircle2, Globe2, RefreshCw, ShieldAlert, Sparkles } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import type { AIAnalysisRecord, SimilarComplaintMatch } from '../types';
import { CATEGORY_LABELS, PriorityIndicator } from './StatusBadge';

interface AIInsightsPanelProps {
  aiAnalysis: AIAnalysisRecord | null;
  similar?: SimilarComplaintMatch[];
  canReanalyze?: boolean;
  busy?: boolean;
  onReanalyze?: () => void;
  onSelectSimilar?: (complaintId: number) => void;
}

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  hi: 'Hindi (हिन्दी)',
  or: 'Odia (ଓଡ଼ିଆ)',
};

export function AIInsightsPanel({
  aiAnalysis,
  similar = [],
  canReanalyze = false,
  busy = false,
  onReanalyze,
  onSelectSimilar,
}: AIInsightsPanelProps) {
  const { t, num } = usePreferences();

  if (!aiAnalysis) {
    return (
      <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <Bot className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
          <span>No triage analysis record attached to this ticket yet.</span>
        </div>
        {canReanalyze && onReanalyze && (
          <button
            type="button"
            disabled={busy}
            onClick={onReanalyze}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{t('aiReanalyze')}</span>
          </button>
        )}
      </div>
    );
  }

  const isGemini = aiAnalysis.engineMode === 'gemini';
  const confidencePct = Math.max(0, Math.min(100, Math.round(aiAnalysis.confidenceScore * 100)));
  const safetyFlags = Array.isArray(aiAnalysis.safetyFlags) ? aiAnalysis.safetyFlags : [];

  return (
    <div className="p-4 sm:p-5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {isGemini ? (
            <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
          ) : (
            <Bot className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
          )}
          <h3 className="text-xs font-bold text-slate-950 dark:text-white">{t('aiInsightsTitle')}</h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
              isGemini ? 'text-blue-700 dark:text-blue-400' : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${isGemini ? 'bg-blue-600' : 'bg-amber-500'}`}
              aria-hidden="true"
            />
            {isGemini ? `${t('aiModeGemini')} (${aiAnalysis.modelName})` : t('aiModeFallback')}
          </span>

          {canReanalyze && onReanalyze && (
            <button
              type="button"
              disabled={busy}
              onClick={onReanalyze}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{t('aiReanalyze')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Classification, Priority, Confidence & Language Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="p-2.5 rounded-lg bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-1">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Predicted Category</p>
          <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
            {CATEGORY_LABELS[aiAnalysis.predictedCategory] || aiAnalysis.predictedCategory}
          </p>
        </div>

        <div className="p-2.5 rounded-lg bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-500 dark:text-slate-400">{t('aiConfidence')}</span>
            <span className="font-mono-num font-bold text-slate-900 dark:text-white">{num(confidencePct)}%</span>
          </div>
          <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                confidencePct >= 75 ? 'bg-emerald-500' : confidencePct >= 50 ? 'bg-blue-600' : 'bg-amber-500'
              }`}
              style={{ width: `${confidencePct}%` }}
            />
          </div>
        </div>

        <div className="p-2.5 rounded-lg bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-1">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{t('aiLanguageDetected')}</p>
          <p className="font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1">
            <Globe2 className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
            <span>{LANGUAGE_NAMES[aiAnalysis.detectedLanguage] || aiAnalysis.detectedLanguage}</span>
          </p>
        </div>

        <div className="p-2.5 rounded-lg bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 space-y-1">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Priority &amp; {t('aiSentiment')}</p>
          <div className="flex items-center justify-between gap-1">
            <PriorityIndicator priority={aiAnalysis.priorityRecommendation} />
            <span className="text-[11px] font-medium capitalize text-slate-600 dark:text-slate-300 truncate">
              {aiAnalysis.sentiment}
            </span>
          </div>
        </div>
      </div>

      {/* Summary & Action */}
      <div className="space-y-2 text-xs">
        <p className="text-slate-800 dark:text-slate-200 leading-relaxed">{aiAnalysis.summary}</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <div className="text-slate-600 dark:text-slate-400">
            <span className="font-semibold text-slate-800 dark:text-slate-200">{t('aiSuggestedDept')}: </span>
            <span>{aiAnalysis.recommendedDepartment}</span>
          </div>
          <div className="text-slate-600 dark:text-slate-400">
            <span className="font-semibold text-slate-800 dark:text-slate-200">{t('aiSuggestedAction')}: </span>
            <span>{aiAnalysis.recommendedAction}</span>
          </div>
        </div>
      </div>

      {/* Safety Flags */}
      {safetyFlags.length > 0 && (
        <div className="p-3 rounded-lg bg-red-50/70 dark:bg-red-950/35 border border-red-200 dark:border-red-900 flex items-start gap-2 text-xs text-red-800 dark:text-red-300">
          <ShieldAlert className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <span className="font-bold">{t('aiSafetyFlags')}: </span>
            <span>{safetyFlags.join(' · ')}</span>
          </div>
        </div>
      )}

      {/* Similar Complaints */}
      {similar.length > 0 && (
        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <p className="text-xs font-bold text-slate-900 dark:text-white">
            {t('aiSimilarTickets')} ({num(similar.length)})
          </p>
          <div className="space-y-1.5">
            {similar.slice(0, 4).map((s) => {
              const simPct = Math.max(0, Math.min(100, Math.round(s.similarityScore * 100)));
              return (
                <div
                  key={s.complaintId}
                  className="p-2.5 rounded-lg bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    {onSelectSimilar ? (
                      <button
                        type="button"
                        onClick={() => onSelectSimilar(s.complaintId)}
                        className="font-mono-num font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        {s.complaintCode}
                      </button>
                    ) : (
                      <span className="font-mono-num font-bold text-slate-900 dark:text-white">{s.complaintCode}</span>
                    )}
                    <span className="text-slate-400 mx-1.5">·</span>
                    <span className="text-slate-700 dark:text-slate-300 truncate">{s.title}</span>
                    <span className="text-slate-400 mx-1.5">·</span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">{s.locality}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="w-16 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div className="h-full bg-blue-600 rounded-full" style={{ width: `${simPct}%` }} />
                    </div>
                    <span className="font-mono-num text-[11px] font-semibold text-slate-700 dark:text-slate-300 w-9 text-right">
                      {num(simPct)}%
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Disclaimer */}
      <div className="flex items-start gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
        {isGemini ? (
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
        ) : (
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
        )}
        <span>{aiAnalysis.disclaimer || t('aiDisclaimer')}</span>
      </div>
    </div>
  );
}
