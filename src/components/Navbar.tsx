import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { Menu, ShieldAlert, X, LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function Navbar() {
  const { user, needsSetup, demoMode, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    setMobileOpen(false);
    navigate('/');
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `px-3 py-1.5 text-sm font-medium rounded transition-colors ${
      isActive
        ? 'bg-blue-50 text-blue-800 border border-blue-200'
        : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
    }`;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white">
      {demoMode && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-1 text-center text-xs font-medium text-amber-900">
          DEMONSTRATION MODE (Local SQLite) — Sample hospitals, junctions, and simulated ESP32 modules are active.
        </div>
      )}
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5" onClick={() => setMobileOpen(false)}>
          <div className="flex h-8 w-8 items-center justify-center rounded bg-navy-900 text-white">
            <ShieldAlert className="h-4 w-4 text-red-400" />
          </div>
          <div>
            <div className="text-base font-bold leading-tight text-navy-900">SmartRoute</div>
            <div className="text-[11px] font-medium text-slate-500">
              Emergency Route Clearance
            </div>
          </div>
        </Link>

        {/* Desktop Nav */}
        <nav className="hidden items-center gap-1.5 md:flex">
          <NavLink to="/" end className={navLinkClass}>
            Home
          </NavLink>

          {!user && (
            <NavLink to="/register" className={navLinkClass}>
              Register Ambulance
            </NavLink>
          )}

          {user && (user.role === 'super_admin' || user.role === 'office_team') && (
            <NavLink to="/admin" className={navLinkClass}>
              Admin Dashboard
            </NavLink>
          )}

          {user && user.role === 'ambulance_operator' && (
            <NavLink to="/operator" className={navLinkClass}>
              Operator Console
            </NavLink>
          )}

          {user && (
            <>
              <NavLink to="/junctions" className={navLinkClass}>
                Junction Monitor
              </NavLink>
              <NavLink to="/history" className={navLinkClass}>
                History & Reports
              </NavLink>
            </>
          )}

          {needsSetup && !user && (
            <NavLink to="/setup" className={navLinkClass}>
              Initial Setup
            </NavLink>
          )}

          {!user ? (
            <Link
              to="/login"
              className="ml-2 rounded bg-blue-700 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-blue-800"
            >
              Sign In
            </Link>
          ) : (
            <div className="ml-3 flex items-center gap-2.5 border-l border-slate-200 pl-3">
              <div className="text-right">
                <div className="text-xs font-semibold text-slate-900">{user.name}</div>
                <div className="text-[11px] uppercase tracking-wide text-slate-500">
                  {user.role.replace('_', ' ')}
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          )}
        </nav>

        {/* Mobile menu button */}
        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          className="rounded border border-slate-200 p-2 text-slate-700 md:hidden"
          aria-label="Toggle navigation"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile Nav */}
      {mobileOpen && (
        <div className="border-t border-slate-200 bg-white px-4 py-3 md:hidden">
          <div className="flex flex-col gap-1.5">
            <NavLink to="/" end className={navLinkClass} onClick={() => setMobileOpen(false)}>
              Home
            </NavLink>
            {!user && (
              <NavLink
                to="/register"
                className={navLinkClass}
                onClick={() => setMobileOpen(false)}
              >
                Register Ambulance
              </NavLink>
            )}
            {user && (user.role === 'super_admin' || user.role === 'office_team') && (
              <NavLink to="/admin" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                Admin Dashboard
              </NavLink>
            )}
            {user && user.role === 'ambulance_operator' && (
              <NavLink
                to="/operator"
                className={navLinkClass}
                onClick={() => setMobileOpen(false)}
              >
                Operator Console
              </NavLink>
            )}
            {user && (
              <>
                <NavLink
                  to="/junctions"
                  className={navLinkClass}
                  onClick={() => setMobileOpen(false)}
                >
                  Junction Monitor
                </NavLink>
                <NavLink
                  to="/history"
                  className={navLinkClass}
                  onClick={() => setMobileOpen(false)}
                >
                  History & Reports
                </NavLink>
              </>
            )}
            {needsSetup && !user && (
              <NavLink to="/setup" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                Initial Setup
              </NavLink>
            )}
            {!user ? (
              <Link
                to="/login"
                onClick={() => setMobileOpen(false)}
                className="mt-1 rounded bg-blue-700 px-3 py-2 text-center text-sm font-semibold text-white"
              >
                Sign In
              </Link>
            ) : (
              <button
                type="button"
                onClick={handleLogout}
                className="mt-2 flex items-center justify-center gap-1.5 rounded border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700"
              >
                <LogOut className="h-4 w-4" />
                Sign Out ({user.email})
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
