import { useState } from 'react';
import { X } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import { api, setAuthToken } from '../services/api';
import type { AuthUser, DistrictCoord } from '../types';

interface AuthModalProps {
  initialMode: 'login' | 'register';
  districts: DistrictCoord[];
  onClose: () => void;
  onSuccess: (user: AuthUser) => void;
}

const DEMO_ACCOUNTS = [
  { label: 'Demo Consumer', email: 'consumer@bijliai.demo', pass: 'Demo@1234', role: 'Consumer' },
  { label: 'Demo Officer (JE)', email: 'officer@bijliai.demo', pass: 'Officer@1234', role: 'Field Officer' },
  { label: 'Demo Admin', email: 'admin@bijliai.demo', pass: 'Admin@1234', role: 'Administrator' },
];

export function AuthModal({ initialMode, districts, onClose, onSuccess }: AuthModalProps) {
  const { t, triggerBulbFlash, showToast } = usePreferences();
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [consumerNumber, setConsumerNumber] = useState('');
  const [district, setDistrict] = useState(districts[0]?.name || 'Khordha (Bhubaneswar)');
  const [locality, setLocality] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === 'login') {
        const res = await api.login(email, password, rememberMe);
        setAuthToken(res.token, res.expiresIn);
        triggerBulbFlash();
        showToast(`Signed in as ${res.user.fullName}`, 'success');
        onSuccess(res.user);
      } else {
        const res = await api.register({
          fullName,
          email,
          phone,
          password,
          consumerNumber,
          district,
          locality,
          rememberMe,
        });
        setAuthToken(res.token, res.expiresIn);
        triggerBulbFlash();
        showToast(`Welcome to BijliAI, ${res.user.fullName}`, 'success');
        onSuccess(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  }

  async function loginAsDemo(demoEmail: string, demoPass: string) {
    setError(null);
    setBusy(true);
    try {
      const res = await api.login(demoEmail, demoPass, rememberMe);
      setAuthToken(res.token, res.expiresIn);
      triggerBulbFlash();
      showToast(`Signed in to ${res.user.role} workspace`, 'success');
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo sign-in failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#111A2E] rounded-xl border border-slate-200 dark:border-slate-800 max-w-md w-full overflow-hidden shadow-xl">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-[#0B1220]">
          <div>
            <h2 className="text-lg font-bold text-slate-950 dark:text-slate-100">
              {mode === 'login' ? t('authSignInTitle') : t('authRegisterTitle')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">{t('authSubtitle')}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          <div className="flex gap-1 p-1 bg-slate-100 dark:bg-[#0B1220] rounded-lg">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                mode === 'login'
                  ? 'bg-white dark:bg-[#111A2E] text-slate-950 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t('btnSignIn')}
            </button>
            <button
              type="button"
              onClick={() => setMode('register')}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                mode === 'register'
                  ? 'bg-white dark:bg-[#111A2E] text-slate-950 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t('authRegisterTitle')}
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === 'register' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Full Name</label>
                  <input
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Subham Mohanty"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1220] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Mobile Number</label>
                    <input
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="9437000000"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1220] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Consumer No.</label>
                    <input
                      value={consumerNumber}
                      onChange={(e) => setConsumerNumber(e.target.value)}
                      placeholder="OD-BHU-..."
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1220] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">District</label>
                    <select
                      value={district}
                      onChange={(e) => setDistrict(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1220] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      {districts.map((d) => (
                        <option key={d.name} value={d.name}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Locality</label>
                    <input
                      value={locality}
                      onChange={(e) => setLocality(e.target.value)}
                      placeholder="e.g. Saheed Nagar"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1220] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1220] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1220] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-600"
              />
              <span>{t('rememberMe')}</span>
            </label>

            <button
              type="submit"
              disabled={busy}
              className="cta-electric w-full py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-all disabled:opacity-60 cursor-pointer"
            >
              {busy ? t('loading') : mode === 'login' ? t('btnSignIn') : t('authRegisterTitle')}
            </button>
          </form>

          {mode === 'login' && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                Demonstration Accounts (Labelled Sample Workspace)
              </p>
              <div className="grid grid-cols-1 gap-2">
                {DEMO_ACCOUNTS.map((acc) => (
                  <button
                    key={acc.email}
                    type="button"
                    disabled={busy}
                    onClick={() => loginAsDemo(acc.email, acc.pass)}
                    className="w-full px-3 py-2 text-left rounded-lg border border-slate-200 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-500 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 transition-colors flex items-center justify-between cursor-pointer"
                  >
                    <div>
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{acc.label}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">{acc.email}</p>
                    </div>
                    <span className="text-xs font-medium text-blue-600 dark:text-blue-400">{acc.role}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
