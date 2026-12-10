import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Cpu,
  FileText,
  MapPin,
  Radio,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function HomePage() {
  const { user, needsSetup } = useAuth();

  return (
    <div className="bg-slate-50">
      {/* Hero Section */}
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:py-16">
          <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7 space-y-5">
              <div className="inline-flex items-center gap-2 rounded border border-slate-200 bg-slate-100 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-navy-800">
                J.N.N Institute of Engineering • Team Wander X
              </div>
              <h1 className="text-3xl font-bold tracking-tight text-navy-900 sm:text-4xl">
                SmartRoute: IoT-Based Emergency Route Clearance System for Ambulances
              </h1>
              <p className="max-w-2xl text-base leading-relaxed text-slate-600">
                SmartRoute coordinates verified ambulances, OpenStreetMap corridor routing, and
                ESP32 traffic-junction alert modules so intersection marshals and automated
                controllers receive advance warning with deterministic safety interlocks.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                {user ? (
                  <Link
                    to={user.role === 'ambulance_operator' ? '/operator' : '/admin'}
                    className="inline-flex items-center gap-2 rounded bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
                  >
                    Open Dashboard
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                ) : (
                  <>
                    <Link
                      to="/register"
                      className="inline-flex items-center gap-2 rounded bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
                    >
                      Register Ambulance
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                    <Link
                      to="/login"
                      className="inline-flex items-center gap-2 rounded border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      Operator / Admin Sign In
                    </Link>
                  </>
                )}
                {needsSetup && !user && (
                  <Link
                    to="/setup"
                    className="inline-flex items-center gap-2 rounded border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-800 hover:bg-red-100"
                  >
                    Complete Initial Admin Setup
                  </Link>
                )}
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded border border-slate-200 bg-slate-50 p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    System Architecture Summary
                  </span>
                  <span className="rounded bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-800">
                    Engineering Build
                  </span>
                </div>
                <dl className="space-y-3 text-sm">
                  <div className="flex justify-between gap-4 border-b border-slate-200 pb-2">
                    <dt className="font-medium text-slate-600">Access Control</dt>
                    <dd className="text-right font-semibold text-navy-900">
                      Super Admin, Office Team, Verified Operator
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 border-b border-slate-200 pb-2">
                    <dt className="font-medium text-slate-600">Mapping & Routing</dt>
                    <dd className="text-right font-semibold text-navy-900">
                      OpenStreetMap + Leaflet + OSRM
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 border-b border-slate-200 pb-2">
                    <dt className="font-medium text-slate-600">Signal Safety Design</dt>
                    <dd className="text-right font-semibold text-navy-900">
                      Conflict Check + Amber + All-Red Interlock
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="font-medium text-slate-600">IoT Junction Layer</dt>
                    <dd className="text-right font-semibold text-navy-900">
                      ESP32 Token Auth API + Local Simulator
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* How the System Works */}
      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <div className="mb-8">
          <h2 className="text-2xl font-bold text-navy-900">Emergency Coordination Workflow</h2>
          <p className="mt-1 text-sm text-slate-600">
            End-to-end operational flow from vehicle verification to safe junction alert clearance.
          </p>
        </div>

        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
          {[
            {
              step: '01',
              icon: ShieldCheck,
              title: 'Vehicle Verification',
              desc: 'Operators submit vehicle registration and documents. Office Team or Super Admin reviews and approves accounts before emergency access is granted.',
            },
            {
              step: '02',
              icon: MapPin,
              title: 'GPS & Hospital Routing',
              desc: 'Approved operators capture GPS (or test coordinates), select a destination hospital, and compute a route with matched corridor junctions.',
            },
            {
              step: '03',
              icon: Radio,
              title: 'Targeted Junction Alerts',
              desc: 'Starting an emergency sends approaching alerts only to junctions along the active route, enforcing conflict-free amber and all-red clearance intervals.',
            },
            {
              step: '04',
              icon: CheckCircle2,
              title: 'Passage & Audit Logging',
              desc: 'As the ambulance passes each junction (via GPS proximity or manual demonstration step), alerts clear sequentially and full records are archived.',
            },
          ].map((item) => (
            <div key={item.step} className="rounded border border-slate-200 bg-white p-5">
              <div className="mb-3 flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-blue-700">STEP {item.step}</span>
                <item.icon className="h-5 w-5 text-navy-700" />
              </div>
              <h3 className="text-base font-semibold text-navy-900">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Key Engineering Features */}
      <section className="border-t border-slate-200 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
          <h2 className="text-2xl font-bold text-navy-900">Key Engineering Capabilities</h2>
          <div className="mt-6 grid gap-6 md:grid-cols-3">
            <div className="rounded border border-slate-200 bg-slate-50 p-5">
              <Activity className="h-5 w-5 text-red-700" />
              <h3 className="mt-3 text-base font-semibold text-navy-900">
                Safe Signal-Control Interlock
              </h3>
              <p className="mt-1.5 text-sm text-slate-600">
                Never turns conflicting directions green simultaneously. Enforces 3s Amber, 2s
                All-Red interlock, pedestrian clearance, and 45s fail-safe reversion. Physical
                relays stay locked until certified controller integration.
              </p>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50 p-5">
              <Cpu className="h-5 w-5 text-blue-700" />
              <h3 className="mt-3 text-base font-semibold text-navy-900">
                Modular ESP32 IoT Interface
              </h3>
              <p className="mt-1.5 text-sm text-slate-600">
                Includes device token authentication, heartbeat monitoring, alert polling, ACK
                logging, and a clear distinction between simulated junction modules and connected
                ESP32 hardware.
              </p>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50 p-5">
              <FileText className="h-5 w-5 text-navy-700" />
              <h3 className="mt-3 text-base font-semibold text-navy-900">
                Audit Trail & CSV Reporting
              </h3>
              <p className="mt-1.5 text-sm text-slate-600">
                Every approval, rejection, deactivation, emergency start/end, and device provisioning
                event is recorded in an immutable audit log, with CSV export for emergency history.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Contact & Footer */}
      <footer className="border-t border-slate-200 bg-navy-900 text-slate-300">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
          <div className="grid gap-8 md:grid-cols-3">
            <div>
              <div className="text-base font-bold text-white">SmartRoute</div>
              <p className="mt-2 text-sm text-slate-400">
                IoT-Based Emergency Route Clearance System for Ambulances. Built for practical,
                safety-first emergency corridor coordination.
              </p>
            </div>
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Project Team
              </div>
              <p className="mt-2 text-sm text-white">Team Wander X</p>
              <p className="text-sm text-slate-400">J.N.N Institute of Engineering</p>
              <p className="text-sm text-slate-400">Kannigaipair, Thiruvallur, Tamil Nadu</p>
            </div>
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Navigation & Contact
              </div>
              <ul className="mt-2 space-y-1 text-sm">
                <li>
                  <Link to="/register" className="hover:text-white">
                    Ambulance Registration
                  </Link>
                </li>
                <li>
                  <Link to="/login" className="hover:text-white">
                    Portal Login
                  </Link>
                </li>
                <li className="text-slate-400">Contact: smartroute-team@jnn.edu.in</li>
              </ul>
            </div>
          </div>
          <div className="mt-8 border-t border-slate-800 pt-6 text-xs text-slate-500">
            SmartRoute Engineering Project — Team Wander X, J.N.N Institute of Engineering.
          </div>
        </div>
      </footer>
    </div>
  );
}
