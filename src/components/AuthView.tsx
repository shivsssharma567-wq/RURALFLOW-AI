import { useState } from 'react';
import { ArrowLeft, CheckCircle2, KeyRound, Mail, Phone, Shield } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api';
import { signInWithGoogle } from '../lib/firebase';
import { ensureWorkspaceForFirebaseUser } from '../lib/firestoreApi';
import type { User } from '../types';

interface AuthViewProps {
  initialMode: 'login' | 'signup';
  onBack: () => void;
  onAuthenticated: (user: User) => void;
}

export function AuthView({ initialMode, onBack, onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot' | 'verify'>(initialMode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  // Login state
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);

  // Signup state
  const [signup, setSignup] = useState({
    fullName: '',
    businessName: '',
    email: '',
    mobile: '',
    password: '',
    confirmPassword: '',
    businessType: 'Agricultural & Produce Aggregator',
    businessLocation: '',
    gstin: '',
    businessAddress: '',
    termsAccepted: false,
  });

  // Verification & Reset state
  const [pendingUser, setPendingUser] = useState<User | null>(null);
  const [emailCode, setEmailCode] = useState('');
  const [devCodeHint, setDevCodeHint] = useState('');
  const [phoneOtp, setPhoneOtp] = useState('');
  const [devPhoneOtpHint, setDevPhoneOtpHint] = useState('');
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetState, setResetState] = useState({ token: '', code: '', newPassword: '', devHint: '' });

  const handleGoogleSignIn = async () => {
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const fbUser = await signInWithGoogle();
      const ctx = await ensureWorkspaceForFirebaseUser(fbUser);
      onAuthenticated(ctx.user);
    } catch (err: any) {
      const msg = err?.message || 'Unable to sign in with Google.';
      if (msg.includes('popup-closed-by-user')) {
        setError('Google sign-in popup was closed before completing.');
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password, rememberMe }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (signup.password !== signup.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!signup.termsAccepted) {
      setError('Please accept the Terms of Service and Privacy Policy.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{
        token: string;
        user: User;
        emailVerificationRequired: boolean;
        devVerificationCode?: string;
      }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(signup),
      });
      setAuthToken(res.token);
      setPendingUser(res.user);
      if (res.devVerificationCode) {
        setDevCodeHint(res.devVerificationCode);
      }
      setMode('verify');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await apiFetch('/api/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ code: emailCode }),
      });
      if (pendingUser) {
        onAuthenticated({ ...pendingUser, emailVerified: true });
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleRequestPhoneOtp = async () => {
    setError('');
    try {
      const res = await apiFetch<{ devOtpPreview?: string; message: string }>('/api/auth/phone-otp/request', {
        method: 'POST',
      });
      setInfo(res.message);
      if (res.devOtpPreview) setDevPhoneOtpHint(res.devOtpPreview);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleVerifyPhoneOtp = async () => {
    setError('');
    try {
      await apiFetch('/api/auth/phone-otp/verify', {
        method: 'POST',
        body: JSON.stringify({ otp: phoneOtp }),
      });
      setInfo('Mobile number verified.');
      if (pendingUser) setPendingUser({ ...pendingUser, phoneVerified: true });
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleForgotRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ resetToken?: string; devResetCode?: string; message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: forgotEmail }),
      });
      setInfo(res.message);
      if (res.resetToken) {
        setResetState((prev) => ({ ...prev, token: res.resetToken!, devHint: res.devResetCode || '' }));
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await apiFetch('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          resetToken: resetState.token,
          code: resetState.code,
          newPassword: resetState.newPassword,
        }),
      });
      setInfo('Password updated. You can now sign in with your new password.');
      setMode('login');
      setResetState({ token: '', code: '', newPassword: '', devHint: '' });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-10 px-4 sm:px-6">
      <div className="max-w-xl w-full mx-auto">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 mb-6 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to RuralFlow AI
        </button>

        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4 mb-6">
            <div>
              <h1 className="text-xl font-bold text-slate-900">
                {mode === 'login' && 'Sign in to RuralFlow AI'}
                {mode === 'signup' && 'Create your business account'}
                {mode === 'forgot' && 'Reset your password'}
                {mode === 'verify' && 'Verify your contact details'}
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                Smarter Routes. Lower Costs. Better Rural Deliveries.
              </p>
            </div>
            {mode !== 'verify' && (
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
                <button
                  type="button"
                  onClick={() => { setMode('login'); setError(''); setInfo(''); }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                    mode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Login
                </button>
                <button
                  type="button"
                  onClick={() => { setMode('signup'); setError(''); setInfo(''); }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                    mode === 'signup' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Sign Up
                </button>
              </div>
            )}
          </div>

          {error && (
            <div className="mb-5 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}
          {info && (
            <div className="mb-5 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
              {info}
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email or Mobile Number</label>
                <input
                  required
                  type="text"
                  placeholder="e.g. ramesh@agrohub.in or +91 98390..."
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-700">Password</label>
                  <button
                    type="button"
                    onClick={() => { setMode('forgot'); setError(''); setInfo(''); }}
                    className="text-xs font-medium text-emerald-800 hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <input
                  required
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-800 focus:ring-emerald-700"
                />
                Remember me on this device (30 days)
              </label>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
              >
                {loading ? 'Signing in...' : 'Sign In'}
              </button>

              <div className="pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={loading}
                  className="w-full flex items-center justify-between p-3 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs text-slate-800 font-medium transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-emerald-800" />
                    <span>Continue with Google (Sync Across All Devices)</span>
                  </span>
                  <span className="text-emerald-800 font-semibold">Sign in</span>
                </button>
              </div>
            </form>
          )}

          {mode === 'signup' && (
            <form onSubmit={handleSignup} className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
                  <input
                    required
                    type="text"
                    value={signup.fullName}
                    onChange={(e) => setSignup({ ...signup, fullName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Business Name *</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. Kisan Agro Distributors"
                    value={signup.businessName}
                    onChange={(e) => setSignup({ ...signup, businessName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email Address *</label>
                  <input
                    required
                    type="email"
                    value={signup.email}
                    onChange={(e) => setSignup({ ...signup, email: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Mobile Number *</label>
                  <input
                    required
                    type="tel"
                    placeholder="+91 98..."
                    value={signup.mobile}
                    onChange={(e) => setSignup({ ...signup, mobile: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Business Type *</label>
                  <select
                    value={signup.businessType}
                    onChange={(e) => setSignup({ ...signup, businessType: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  >
                    <option>Agricultural & Produce Aggregator</option>
                    <option>Dairy & Milk Collection</option>
                    <option>Grocery & Kirana Distributor</option>
                    <option>FMCG & Beverage Wholesale</option>
                    <option>Rural Pharmacy & Healthcare Supply</option>
                    <option>Local Retail & E-Commerce</option>
                    <option>Rural Delivery / Courier Service</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Operating Location (Town/District) *</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. Barabanki, UP"
                    value={signup.businessLocation}
                    onChange={(e) => setSignup({ ...signup, businessLocation: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN (Optional)</label>
                  <input
                    type="text"
                    placeholder="22AAAAA0000A1Z5"
                    value={signup.gstin}
                    onChange={(e) => setSignup({ ...signup, gstin: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Depot Address (Optional)</label>
                  <input
                    type="text"
                    placeholder="Near Mandi Gate, Block Road"
                    value={signup.businessAddress}
                    onChange={(e) => setSignup({ ...signup, businessAddress: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Password (min 8 chars) *</label>
                  <input
                    required
                    minLength={8}
                    type="password"
                    value={signup.password}
                    onChange={(e) => setSignup({ ...signup, password: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Confirm Password *</label>
                  <input
                    required
                    minLength={8}
                    type="password"
                    value={signup.confirmPassword}
                    onChange={(e) => setSignup({ ...signup, confirmPassword: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={signup.termsAccepted}
                  onChange={(e) => setSignup({ ...signup, termsAccepted: e.target.checked })}
                  className="mt-0.5 rounded border-slate-300 text-emerald-800 focus:ring-emerald-700"
                />
                <span>I agree to the Terms of Service and Privacy Policy for business logistics data processing.</span>
              </label>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
              >
                {loading ? 'Creating workspace...' : 'Create Free Business Account'}
              </button>

              <div className="pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={loading}
                  className="w-full flex items-center justify-between p-3 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs text-slate-800 font-medium transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-emerald-800" />
                    <span>Continue with Google (Sync Across All Devices)</span>
                  </span>
                  <span className="text-emerald-800 font-semibold">Sign up</span>
                </button>
              </div>
            </form>
          )}

          {mode === 'verify' && pendingUser && (
            <div className="space-y-6">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Mail className="w-4 h-4 text-emerald-800" />
                  Email Verification Required
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  Enter the 6-digit verification code for <strong>{pendingUser.email}</strong>.
                </p>
                {devCodeHint && (
                  <p className="mt-2 text-xs font-mono-num text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2.5 py-1.5 inline-block">
                    Development verification code: <strong>{devCodeHint}</strong>
                  </p>
                )}
                <form onSubmit={handleVerifyEmail} className="mt-3 flex gap-2">
                  <input
                    required
                    type="text"
                    placeholder="6-digit code"
                    value={emailCode}
                    onChange={(e) => setEmailCode(e.target.value)}
                    className="flex-1 px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                  <button
                    type="submit"
                    disabled={loading}
                    className="px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-lg cursor-pointer"
                  >
                    Verify & Continue
                  </button>
                </form>
              </div>

              <div className="p-4 rounded-xl bg-white border border-slate-200">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Phone className="w-4 h-4 text-teal-700" />
                    Phone OTP Verification (Optional)
                  </div>
                  {pendingUser.phoneVerified && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                      <CheckCircle2 className="w-4 h-4" /> Verified
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  SMS provider architecture ready for {pendingUser.mobile}.
                </p>
                {devPhoneOtpHint && (
                  <p className="mt-2 text-xs font-mono-num text-teal-800">Preview OTP: {devPhoneOtpHint}</p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleRequestPhoneOtp}
                    className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    Send OTP
                  </button>
                  <input
                    type="text"
                    placeholder="OTP"
                    value={phoneOtp}
                    onChange={(e) => setPhoneOtp(e.target.value)}
                    className="w-28 px-2.5 py-1.5 text-xs font-mono-num border border-slate-300 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={handleVerifyPhoneOtp}
                    className="px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg cursor-pointer"
                  >
                    Verify OTP
                  </button>
                </div>
              </div>
            </div>
          )}

          {mode === 'forgot' && (
            <div className="space-y-5">
              {!resetState.token ? (
                <form onSubmit={handleForgotRequest} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Registered Email Address</label>
                    <input
                      required
                      type="email"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-lg cursor-pointer"
                  >
                    {loading ? 'Generating reset code...' : 'Send Reset Code'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleResetPassword} className="space-y-4">
                  {resetState.devHint && (
                    <p className="text-xs font-mono-num bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 py-2 rounded-lg">
                      Development Reset Code: <strong>{resetState.devHint}</strong>
                    </p>
                  )}
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Reset Code</label>
                    <input
                      required
                      type="text"
                      value={resetState.code}
                      onChange={(e) => setResetState({ ...resetState, code: e.target.value })}
                      className="w-full px-3.5 py-2.5 text-sm font-mono-num border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">New Password (min 8 chars)</label>
                    <input
                      required
                      minLength={8}
                      type="password"
                      value={resetState.newPassword}
                      onChange={(e) => setResetState({ ...resetState, newPassword: e.target.value })}
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-lg cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2"><KeyRound className="w-4 h-4" /> Update Password</span>
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
