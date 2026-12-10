import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { AuthUser } from '../../shared/types';

export function LoginPage() {
  const { demoMode, needsSetup, refreshAuth } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiRequest<{ user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      await refreshAuth();
      if (res.user.role === 'ambulance_operator') {
        navigate('/operator');
      } else {
        navigate('/admin');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <div className="rounded border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2 text-navy-900">
          <Lock className="h-5 w-5 text-blue-700" />
          <h1 className="text-xl font-bold">SmartRoute Sign In</h1>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          Sign in with your Super Admin, Office Team, or Ambulance Operator credentials.
        </p>

        {needsSetup && (
          <div className="mt-4 rounded border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            No Super Admin account exists yet.{' '}
            <Link to="/setup" className="font-semibold underline">
              Run initial Super Admin setup
            </Link>{' '}
            or run <code className="font-mono">npm run seed:demo</code> locally.
          </div>
        )}

        {error && (
          <div className="mt-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-700">
              Email Address
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="operator@service.org"
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-700">
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            {submitting ? 'Signing In...' : 'Sign In'}
          </button>
        </form>

        <div className="mt-5 border-t border-slate-200 pt-4 text-center text-sm text-slate-600">
          Need to register an ambulance?{' '}
          <Link to="/register" className="font-semibold text-blue-700 hover:underline">
            Submit Vehicle Registration
          </Link>
        </div>

        {demoMode && (
          <div className="mt-5 rounded border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
            <div className="font-semibold text-navy-900">Local Demonstration Mode Guide</div>
            <p className="mt-1 text-slate-600">
              Run <code className="font-mono">npm run seed:demo</code> in the project terminal to
              create local demo accounts (documented in <code className="font-mono">README.md</code>
              ).
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
