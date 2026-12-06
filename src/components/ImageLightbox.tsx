import { useEffect } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';

interface ImageLightboxProps {
  imageUrl: string | null;
  caption?: string;
  onClose: () => void;
}

export function ImageLightbox({ imageUrl, caption, onClose }: ImageLightboxProps) {
  const { t } = usePreferences();

  useEffect(() => {
    if (!imageUrl) return;
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [imageUrl, onClose]);

  if (!imageUrl) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label={caption || 'Attachment image preview'}
      onClick={onClose}
    >
      <div
        className="relative max-w-3xl w-full rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
            {caption || 'Uploaded Attachment'}
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={imageUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Original</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('lightboxClose')}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="bg-slate-100 dark:bg-slate-950 flex items-center justify-center max-h-[78vh] overflow-auto p-3">
          <img
            src={imageUrl}
            alt={caption || 'Grievance attachment'}
            className="max-h-[72vh] w-auto object-contain rounded-lg"
          />
        </div>
      </div>
    </div>
  );
}
