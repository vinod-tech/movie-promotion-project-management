import {Film, Lock, ShieldCheck} from 'lucide-react';
import {useState} from 'react';
import {AuthSessionPayload, AuthStatusPayload} from '../../shared/types';
import {api} from '../lib/api';

interface LoginViewProps {
  authStatus: AuthStatusPayload;
  onAuthenticated: (session: AuthSessionPayload) => void;
}

export function LoginView({authStatus, onAuthenticated}: LoginViewProps) {
  const [mode, setMode] = useState<'claim' | 'login'>(
    authStatus.adminClaimed ? 'login' : 'claim',
  );
  const [name, setName] = useState('Devika Menon');
  const [email, setEmail] = useState('admin@ihorsepictures.com');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    if (mode === 'claim') {
      if (password.length < 8) {
        setError('Administrator password must be at least 8 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      setSubmitting(true);
      try {
        const session = await api.claimAdmin({
          name: name.trim(),
          email: email.trim(),
          password,
        });
        onAuthenticated(session);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      const session = await api.login({
        email: email.trim(),
        password,
      });
      onAuthenticated(session);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg overflow-hidden">
        {/* Brand Header */}
        <div className="px-6 py-5 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded bg-slate-900 text-amber-400 flex items-center justify-center shrink-0">
              <Film className="w-4 h-4" />
            </div>
            <div>
              <div className="font-display font-bold text-base tracking-tight text-slate-900">
                iHorse Pictures
              </div>
              <div className="text-[11px] text-slate-500">
                Movie Promotion Project Management
              </div>
            </div>
          </div>
          <span className="text-[11px] font-mono text-slate-500">
            {authStatus.storageMode === 'aws-dynamodb'
              ? 'DynamoDB'
              : 'DynamoDB Store'}
          </span>
        </div>

        {/* Mode Toggle when Admin not yet claimed */}
        {!authStatus.adminClaimed && (
          <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50 text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setMode('claim');
                setError('');
              }}
              className={`py-2.5 text-center transition-colors ${
                mode === 'claim'
                  ? 'bg-white text-slate-900 border-b-2 border-slate-900'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              First-Run Admin Setup
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`py-2.5 text-center transition-colors ${
                mode === 'login'
                  ? 'bg-white text-slate-900 border-b-2 border-slate-900'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Existing Sign In
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
          {mode === 'claim' ? (
            <div className="p-3 rounded bg-slate-50 border border-slate-200 text-slate-700 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-slate-900 shrink-0 mt-0.5" />
              <div>
                <div className="font-medium text-slate-900">
                  Initialize Administrator Access
                </div>
                <p className="text-slate-500 mt-0.5">
                  Set the primary Admin password stored in DynamoDB (`{authStatus.tableName}`). Once claimed, use the Admin console to provision team logins and roles.
                </p>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-2.5 text-slate-600">
              <Lock className="w-4 h-4 text-slate-900 shrink-0 mt-0.5" />
              <div>
                <div className="font-medium text-slate-900 text-sm">
                  Role-Based Sign In
                </div>
                <p className="text-slate-500 mt-0.5">
                  Sign in with your iHorse Pictures or partner studio credentials. Menus and permissions adapt automatically to your assigned role.
                </p>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded bg-red-50 border border-red-200 text-red-700">
              {error}
            </div>
          )}

          {mode === 'claim' && (
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Administrator Name
              </label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full h-9 px-3 rounded border border-slate-200 text-slate-900"
              />
            </div>
          )}

          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Work Email
            </label>
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@ihorsepictures.com"
              className="w-full h-9 px-3 rounded border border-slate-200 text-slate-900"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Password
            </label>
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={
                mode === 'claim' ? 'Minimum 8 characters' : 'Enter password'
              }
              className="w-full h-9 px-3 rounded border border-slate-200 text-slate-900"
            />
          </div>

          {mode === 'claim' && (
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Confirm Administrator Password
              </label>
              <input
                required
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full h-9 px-3 rounded border border-slate-200 text-slate-900"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-10 rounded bg-slate-900 text-white font-medium hover:bg-slate-800 transition-colors disabled:opacity-50"
          >
            {submitting
              ? 'Authenticating...'
              : mode === 'claim'
                ? 'Claim Admin Account & Enter'
                : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
}
