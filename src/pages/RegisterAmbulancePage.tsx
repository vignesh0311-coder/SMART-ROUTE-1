import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, FileUp, Truck } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export function RegisterAmbulancePage() {
  const { demoMode } = useAuth();
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [serviceName, setServiceName] = useState('');
  const [operatingArea, setOperatingArea] = useState('');
  const [driverName, setDriverName] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [documentFile, setDocumentFile] = useState<File | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedInfo, setSubmittedInfo] = useState<{
    vehicleNumber: string;
    message: string;
  } | null>(null);

  const fillDemoSample = () => {
    const suffix = Math.floor(1000 + Math.random() * 8999);
    setVehicleNumber(`TN-18-SR-${suffix}`);
    setServiceName('JNN Emergency Response Demo Unit');
    setOperatingArea('Red Hills / Thiruvallur Corridor');
    setDriverName('Suresh Babu (Demo)');
    setContactNumber('+91-98400-55123');
    setEmail(`demo.amb.${suffix}@smartroute.demo`);
    setPassword('DemoAmbulance#2026');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.append('vehicleNumber', vehicleNumber);
      formData.append('serviceName', serviceName);
      formData.append('operatingArea', operatingArea);
      formData.append('driverName', driverName);
      formData.append('contactNumber', contactNumber);
      formData.append('email', email);
      formData.append('password', password);
      if (documentFile) {
        formData.append('document', documentFile);
      }

      const res = await apiRequest<{
        message: string;
        ambulance: { vehicleNumber: string; status: string };
      }>('/api/auth/register-ambulance', {
        method: 'POST',
        body: formData,
      });

      setSubmittedInfo({
        vehicleNumber: res.ambulance.vehicleNumber,
        message: res.message,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (submittedInfo) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12">
        <div className="rounded border border-emerald-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2.5 text-emerald-700">
            <CheckCircle2 className="h-6 w-6" />
            <h1 className="text-xl font-bold text-navy-900">Registration Submitted</h1>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-slate-700">{submittedInfo.message}</p>
          <div className="mt-4 rounded border border-slate-200 bg-slate-50 p-4 text-sm">
            <div>
              <span className="font-semibold text-slate-700">Vehicle Number: </span>
              <span className="font-mono font-bold text-navy-900">
                {submittedInfo.vehicleNumber}
              </span>
            </div>
            <div className="mt-1">
              <span className="font-semibold text-slate-700">Current Status: </span>
              <span className="inline-block rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                PENDING APPROVAL
              </span>
            </div>
          </div>
          <p className="mt-4 text-xs text-slate-500">
            Emergency controls remain disabled until an administrator verifies and approves your
            vehicle registration.
          </p>
          <div className="mt-6 flex gap-3">
            <Link
              to="/login"
              className="rounded bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
            >
              Go to Sign In
            </Link>
            <Link
              to="/"
              className="rounded border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Back to Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <div className="rounded border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-2.5">
            <Truck className="h-5 w-5 text-blue-700" />
            <div>
              <h1 className="text-xl font-bold text-navy-900">Ambulance Registration</h1>
              <p className="text-xs text-slate-600">
                All registrations require Super Admin or Office Team verification before activation.
              </p>
            </div>
          </div>
          {demoMode && (
            <button
              type="button"
              onClick={fillDemoSample}
              className="rounded border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100"
            >
              Fill Sample Demo Data
            </button>
          )}
        </div>

        {error && (
          <div className="mt-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-700">
              Vehicle Registration Number *
            </label>
            <input
              type="text"
              required
              value={vehicleNumber}
              onChange={(e) => setVehicleNumber(e.target.value)}
              placeholder="TN-01-AB-1234"
              className="w-full rounded border border-slate-300 px-3 py-2 font-mono text-sm uppercase focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-700">
              Hospital / Service Name *
            </label>
            <input
              type="text"
              required
              value={serviceName}
              onChange={(e) => setServiceName(e.target.value)}
              placeholder="e.g. City Emergency Ambulance Service"
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-700">
              Operating Area *
            </label>
            <input
              type="text"
              required
              value={operatingArea}
              onChange={(e) => setOperatingArea(e.target.value)}
              placeholder="e.g. Red Hills / Ambattur"
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-700">
              Driver / Operator Name *
            </label>
            <input
              type="text"
              required
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
              placeholder="Full name"
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-700">
              Contact Number *
            </label>
            <input
              type="tel"
              required
              value={contactNumber}
              onChange={(e) => setContactNumber(e.target.value)}
              placeholder="+91-98400-00000"
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-700">
              Email Address *
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="driver@hospital.org"
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-700">
              Password (Min 8 Characters) *
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-700">
              Supporting Document (RC / Hospital Authorization — PDF, PNG, JPG max 5 MB)
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 rounded border border-dashed border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-600 hover:bg-slate-100">
              <FileUp className="h-4 w-4 text-slate-500" />
              <span>{documentFile ? documentFile.name : 'Choose optional verification document...'}</span>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg"
                onChange={(e) => setDocumentFile(e.target.files?.[0] || null)}
                className="hidden"
              />
            </label>
          </div>

          <div className="sm:col-span-2 pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {submitting ? 'Submitting Registration...' : 'Submit Ambulance Registration'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
