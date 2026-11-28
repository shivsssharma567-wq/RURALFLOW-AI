import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  MapPin,
  Route,
  Truck,
  WifiOff,
  ShieldCheck,
  BarChart3,
  Package,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { PricingPlan } from '../types';

interface LandingPageProps {
  onNavigateAuth: (mode: 'login' | 'signup') => void;
}

export function LandingPage({ onNavigateAuth }: LandingPageProps) {
  const [plans, setPlans] = useState<PricingPlan[]>([]);
  const [contactOpen, setContactOpen] = useState(false);
  const [legalModal, setLegalModal] = useState<'privacy' | 'terms' | 'deletion' | null>(null);
  const [contactForm, setContactForm] = useState({ name: '', email: '', businessName: '', message: '' });
  const [contactStatus, setContactStatus] = useState<{ type: 'idle' | 'sending' | 'ok' | 'err'; msg?: string }>({ type: 'idle' });
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [hubImgFailed, setHubImgFailed] = useState(false);
  const [driverImgFailed, setDriverImgFailed] = useState(false);

  useEffect(() => {
    apiFetch<{ plans: PricingPlan[] }>('/api/public/pricing')
      .then((d) => setPlans(d.plans || []))
      .catch(() => {});
  }, []);

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactStatus({ type: 'sending' });
    try {
      const res = await apiFetch('/api/public/contact', {
        method: 'POST',
        body: JSON.stringify(contactForm),
      });
      setContactStatus({ type: 'ok', msg: res.message || 'Inquiry received.' });
      setContactForm({ name: '', email: '', businessName: '', message: '' });
    } catch (err: any) {
      setContactStatus({ type: 'err', msg: err.message });
    }
  };

  const problems = [
    { title: 'Expensive transportation', desc: 'Half-empty trips to nearby villages multiply fuel and driver costs every week.' },
    { title: 'Scattered deliveries', desc: 'Orders arrive from different panchayats without geographic grouping before dispatch.' },
    { title: 'Poor route planning', desc: 'Manual stop ordering wastes kilometers on narrow rural link roads.' },
    { title: 'Difficult rural addresses', desc: 'Customers rely on landmarks like schools, canal bridges, and banyan chowks instead of street numbers.' },
    { title: 'Delivery delays', desc: 'No early warning when multi-stop routes risk missing mandi or shop deadlines.' },
    { title: 'Poor connectivity', desc: 'Drivers lose signal between villages and cannot view instructions or update delivery status.' },
  ];

  const steps = [
    { num: '01', title: 'Add Orders', desc: 'Enter orders individually, upload a CSV sheet, or paste unstructured village delivery notes.' },
    { num: '02', title: 'AI Groups Deliveries', desc: 'RuralFlow clusters nearby villages and panchayats into capacity-safe delivery groups.' },
    { num: '03', title: 'Optimize Routes', desc: 'Choose Cheapest, Fastest, Balanced, or Minimum Distance planning with real cost estimates.' },
    { num: '04', title: 'Assign Drivers', desc: 'Match vehicles by weight capacity and dispatch drivers with structured landmark cards.' },
    { num: '05', title: 'Track Deliveries', desc: 'Drivers update status and capture OTP, signature, or photo proof even offline.' },
    { num: '06', title: 'Analyze Savings', desc: 'Measure trips avoided, fuel cost reduced, and estimated CO2 saved from actual operations.' },
  ];

  const industries = [
    'Agriculture & Seeds',
    'Dairy Collection',
    'Mandi & Produce',
    'Grocery & Kirana',
    'Local Retail',
    'Rural Pharmacies',
    'FMCG Distributors',
    'Small Manufacturers',
    'Regional E-Commerce',
    'Rural Couriers',
  ];

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a href="#top" className="text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 font-display">
            RuralFlow AI
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#capabilities" className="hover:text-emerald-800 transition-colors whitespace-nowrap shrink-0">Capabilities</a>
            <a href="#how-it-works" className="hover:text-emerald-800 transition-colors whitespace-nowrap shrink-0">How It Works</a>
            <a href="#industries" className="hover:text-emerald-800 transition-colors whitespace-nowrap shrink-0">Industries</a>
            <a href="#pricing" className="hover:text-emerald-800 transition-colors whitespace-nowrap shrink-0">Pricing</a>
            <button
              type="button"
              onClick={() => onNavigateAuth('login')}
              className="hover:text-emerald-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigateAuth('signup')}
              className="px-4 py-2 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Get Started Free
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section id="top" className="max-w-7xl mx-auto px-4 sm:px-6 pt-12 pb-16 lg:pt-16 lg:pb-24">
        <div className="grid lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-sm font-medium text-emerald-800 mb-3">
              AI-Powered Logistics for Rural and Semi-Urban India
            </p>
            <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-[1.1] max-w-xl [text-wrap:balance]">
              Smarter Logistics for Rural India
            </h1>
            <p className="mt-5 text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
              Optimize routes, reduce delivery costs, manage orders, and deliver faster with AI-powered logistics built for rural and semi-urban businesses.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => onNavigateAuth('signup')}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Get Started Free
                <ArrowRight className="w-4 h-4" />
              </button>
              <a
                href="#capabilities"
                className="inline-flex items-center px-5 py-3 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Explore Features
              </a>
              <button
                type="button"
                onClick={() => onNavigateAuth('login')}
                className="md:hidden inline-flex items-center px-4 py-3 text-sm font-semibold text-emerald-800 hover:underline whitespace-nowrap shrink-0"
              >
                Sign In
              </button>
            </div>

            <div className="mt-8 pt-6 border-t border-slate-200 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-500">
              <span>Smart Route Planning</span>
              <span aria-hidden="true">·</span>
              <span>Vehicle Capacity Optimization</span>
              <span aria-hidden="true">·</span>
              <span>Offline-Ready Driver App</span>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[320px] rounded-2xl overflow-hidden border border-slate-200 bg-slate-100 relative">
              {!heroImgFailed ? (
                <img
                  src="/src/assets/images/hero_rural_logistics_1795774820714.jpg"
                  alt="Rural Indian commercial delivery van loading agricultural produce crates at a regional dispatch hub"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-10 bg-gradient-to-br from-emerald-50 to-slate-100 text-emerald-900">
                  <Truck className="w-14 h-14 mb-3 text-emerald-800" />
                  <p className="font-semibold text-lg">RuralFlow AI Dispatch Hub</p>
                  <p className="text-sm text-slate-600 mt-1 text-center">Deliver more with fewer trips, lower costs, and smarter routes.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Problem & Solution */}
      <section className="bg-slate-50 border-y border-slate-200 py-16 lg:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="max-w-2xl">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Why rural and semi-urban deliveries cost too much
            </h2>
            <p className="mt-3 text-slate-600 text-base">
              Urban courier software assumes house numbers, high-speed 5G, and dense city blocks. Local distributors, agro-suppliers, and rural retailers face very different realities.
            </p>
          </div>

          <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {problems.map((item) => (
              <div key={item.title} className="bg-white rounded-xl border border-slate-200 p-6">
                <h3 className="text-base font-semibold text-slate-900">{item.title}</h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>

          <div className="mt-12 bg-emerald-900 text-white rounded-2xl p-8 sm:p-10 grid lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-8">
              <p className="text-sm font-medium text-emerald-200">The RuralFlow AI Approach</p>
              <h3 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight">
                Deliver more with fewer trips, lower costs, and smarter routes.
              </h3>
              <p className="mt-3 text-emerald-100 text-sm sm:text-base max-w-2xl leading-relaxed">
                Combine nearby village orders, match cargo weight to the most economical vehicle, guide drivers with Panchayat and landmark cards, and calculate real rupee savings before dispatch.
              </p>
            </div>
            <div className="lg:col-span-4 flex lg:justify-end">
              <button
                type="button"
                onClick={() => onNavigateAuth('signup')}
                className="px-6 py-3 bg-white text-emerald-950 hover:bg-emerald-50 font-semibold text-sm rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Create Free Account
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="max-w-7xl mx-auto px-4 sm:px-6 py-16 lg:py-24">
        <div className="max-w-2xl">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            How RuralFlow AI works from order to doorstep
          </h2>
          <p className="mt-3 text-slate-600">
            Built in plain language for business owners, dispatchers, and field drivers.
          </p>
        </div>

        <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-10">
          {steps.map((s) => (
            <div key={s.num} className="pt-4 border-t border-slate-200">
              <div className="font-mono-num text-sm font-semibold text-emerald-800">{s.num}</div>
              <h3 className="mt-2 text-lg font-semibold text-slate-900">{s.title}</h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Capabilities Asymmetric Bento Grid */}
      <section id="capabilities" className="bg-slate-50 border-y border-slate-200 py-16 lg:py-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="max-w-2xl">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Complete logistics intelligence for local fleets
            </h2>
            <p className="mt-3 text-slate-600">
              Every module works together on live order, vehicle, and village records.
            </p>
          </div>

          <div className="mt-10 grid lg:grid-cols-12 gap-6">
            {/* Marquee Card 1 */}
            <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 overflow-hidden grid sm:grid-cols-2">
              <div className="p-6 sm:p-8 flex flex-col justify-between">
                <div>
                  <Route className="w-6 h-6 text-emerald-800 mb-4" />
                  <h3 className="text-xl font-bold text-slate-900">Smart Order Grouping & Cost Optimization</h3>
                  <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                    Automatically identifies orders heading to the same village or panchayat cluster. Compares single-trip baseline cost against consolidated AI routes using your actual fuel price and vehicle mileage.
                  </p>
                </div>
                <div className="mt-6 text-xs text-slate-500">
                  Cheapest · Fastest · Balanced · Minimum Distance
                </div>
              </div>
              <div className="min-h-[240px] bg-slate-100">
                {!hubImgFailed ? (
                  <img
                    src="/src/assets/images/rural_hub_dispatch_1795774820186.jpg"
                    alt="Dispatcher organizing parcels and reviewing route plan at rural depot"
                    referrerPolicy="no-referrer"
                    onError={() => setHubImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center p-6 text-slate-500 text-sm">Dispatch Operations</div>
                )}
              </div>
            </div>

            {/* Marquee Card 2 */}
            <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col">
              <div className="h-48 bg-slate-100">
                {!driverImgFailed ? (
                  <img
                    src="/src/assets/images/driver_village_delivery_1795774821171.jpg"
                    alt="Rural delivery driver checking delivery stop details near village landmark"
                    referrerPolicy="no-referrer"
                    onError={() => setDriverImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-slate-500 text-sm">Field Driver Mobile App</div>
                )}
              </div>
              <div className="p-6 flex-1 flex flex-col justify-between">
                <div>
                  <WifiOff className="w-6 h-6 text-teal-700 mb-3" />
                  <h3 className="text-lg font-bold text-slate-900">Offline-First Driver App & Rural Addresses</h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    Drivers cache assigned routes, landmarks, Gram Panchayat names, and delivery notes locally. Status updates and proof sync automatically when connectivity returns.
                  </p>
                </div>
              </div>
            </div>

            {/* Supporting Capabilities */}
            <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 p-6">
              <Package className="w-5 h-5 text-emerald-800 mb-3" />
              <h3 className="text-base font-semibold text-slate-900">Load & Capacity Optimization</h3>
              <p className="mt-2 text-sm text-slate-600">
                Tracks payload weight against every vehicle's limit and prevents overloading during dispatch planning.
              </p>
            </div>

            <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 p-6">
              <MapPin className="w-5 h-5 text-emerald-800 mb-3" />
              <h3 className="text-base font-semibold text-slate-900">ETA & Delay Risk Prediction</h3>
              <p className="mt-2 text-sm text-slate-600">
                Flags stops likely to miss deadlines based on village road speed, stop count, and historical delays—with stop reorder suggestions.
              </p>
            </div>

            <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 p-6">
              <BarChart3 className="w-5 h-5 text-emerald-800 mb-3" />
              <h3 className="text-base font-semibold text-slate-900">RuralFlow Copilot & What-If Planner</h3>
              <p className="mt-2 text-sm text-slate-600">
                Ask questions grounded in your live database or compare switching vehicles before confirming a dispatch plan.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Industries */}
      <section id="industries" className="max-w-7xl mx-auto px-4 sm:px-6 py-16 lg:py-20">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Built for essential rural supply chains
            </h2>
            <p className="mt-2 text-slate-600">
              Supports last-mile village deliveries as well as farm-to-mandi and dairy collection runs.
            </p>
          </div>
        </div>

        <div className="mt-8 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          {industries.map((ind) => (
            <div key={ind} className="rounded-xl border border-slate-200 bg-white px-4 py-4 text-sm font-medium text-slate-800">
              {ind}
            </div>
          ))}
        </div>
      </section>

      {/* Configurable Pricing */}
      <section id="pricing" className="bg-slate-50 border-t border-slate-200 py-16 lg:py-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="max-w-2xl">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Transparent plans as your fleet grows
            </h2>
            <p className="mt-2 text-slate-600">
              Start free with full route optimization. Plans are configurable by platform administrators without lock-in.
            </p>
          </div>

          <div className="mt-10 grid md:grid-cols-3 gap-6">
            {plans.map((plan) => (
              <div
                key={plan.id}
                className={`rounded-2xl bg-white p-7 flex flex-col justify-between border ${
                  plan.id === 'growth' ? 'border-emerald-700 ring-1 ring-emerald-700' : 'border-slate-200'
                }`}
              >
                <div>
                  <h3 className="text-lg font-bold text-slate-900">{plan.name}</h3>
                  <p className="text-xs text-slate-500 mt-1">{plan.audience}</p>
                  <div className="mt-5 flex items-baseline gap-1">
                    <span className="text-3xl font-bold font-mono-num text-slate-900">
                      {plan.monthlyPriceInr === 0 ? '₹0' : `₹${plan.monthlyPriceInr.toLocaleString('en-IN')}`}
                    </span>
                    {plan.monthlyPriceInr > 0 && <span className="text-sm text-slate-500">/ month</span>}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{plan.billingNote}</p>

                  <ul className="mt-6 space-y-2.5 text-sm text-slate-700">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => onNavigateAuth('signup')}
                  className={`mt-8 w-full py-2.5 px-4 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                    plan.id === 'growth'
                      ? 'bg-emerald-800 hover:bg-emerald-900 text-white'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-900'
                  }`}
                >
                  Start with {plan.name}
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16 lg:py-20">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 sm:p-12 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Start optimizing your deliveries today.
            </h2>
            <p className="mt-2 text-slate-600">
              Less distance. Less cost. More deliveries.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigateAuth('signup')}
              className="px-6 py-3 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Create Free Account
            </button>
            <button
              type="button"
              onClick={() => setContactOpen(true)}
              className="px-6 py-3 border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Contact Us
            </button>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white py-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-sm text-slate-500">
          <div>
            <span className="font-semibold text-slate-900">RuralFlow AI</span>
            <span className="mx-2" aria-hidden="true">·</span>
            <span>Smarter Routes. Lower Costs. Better Rural Deliveries.</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <button type="button" onClick={() => setLegalModal('privacy')} className="hover:text-slate-900 cursor-pointer">
              Privacy Policy
            </button>
            <button type="button" onClick={() => setLegalModal('terms')} className="hover:text-slate-900 cursor-pointer">
              Terms of Service
            </button>
            <button type="button" onClick={() => setLegalModal('deletion')} className="hover:text-slate-900 cursor-pointer">
              Data Deletion
            </button>
            <button type="button" onClick={() => setContactOpen(true)} className="hover:text-slate-900 cursor-pointer">
              Support
            </button>
          </div>
        </div>
      </footer>

      {/* Contact Us Modal */}
      {contactOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-slate-900">Contact RuralFlow AI</h3>
              <button type="button" onClick={() => setContactOpen(false)} className="p-1.5 text-slate-500 hover:text-slate-900">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleContactSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Your Name</label>
                <input
                  required
                  type="text"
                  value={contactForm.name}
                  onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email Address</label>
                <input
                  required
                  type="email"
                  value={contactForm.email}
                  onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Business Name</label>
                <input
                  type="text"
                  value={contactForm.businessName}
                  onChange={(e) => setContactForm({ ...contactForm, businessName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">How can we help?</label>
                <textarea
                  required
                  rows={3}
                  value={contactForm.message}
                  onChange={(e) => setContactForm({ ...contactForm, message: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
              </div>
              {contactStatus.msg && (
                <p className={`text-xs ${contactStatus.type === 'err' ? 'text-red-600' : 'text-emerald-700'}`}>
                  {contactStatus.msg}
                </p>
              )}
              <button
                type="submit"
                disabled={contactStatus.type === 'sending'}
                className="w-full py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-lg disabled:opacity-50"
              >
                {contactStatus.type === 'sending' ? 'Sending...' : 'Send Message'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Privacy / Terms / Data Deletion Modal */}
      {legalModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-6 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-800" />
                <h3 className="text-lg font-bold text-slate-900">
                  {legalModal === 'privacy' && 'Privacy Policy'}
                  {legalModal === 'terms' && 'Terms of Service'}
                  {legalModal === 'deletion' && 'Data & Account Deletion Policy'}
                </h3>
              </div>
              <button type="button" onClick={() => setLegalModal(null)} className="p-1.5 text-slate-500 hover:text-slate-900">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="text-sm text-slate-600 space-y-3 leading-relaxed">
              {legalModal === 'privacy' && (
                <>
                  <p>RuralFlow AI collects only the operational logistics data you provide: business profile details, customer delivery addresses, village landmarks, driver contact details, and route records.</p>
                  <p>Driver GPS updates are recorded strictly with explicit driver consent and used solely for active delivery tracking and ETA accuracy.</p>
                  <p>Your business data is isolated per workspace and never shared with external third-party advertisers.</p>
                </>
              )}
              {legalModal === 'terms' && (
                <>
                  <p>By using RuralFlow AI, you confirm that you have authority to manage customer delivery records and driver dispatch assignments for your business.</p>
                  <p>Route estimates, fuel costs, and CO2 savings are planning estimates calculated from your configured vehicle mileage and fuel rates.</p>
                </>
              )}
              {legalModal === 'deletion' && (
                <>
                  <p>You retain full ownership of your business records. Authenticated account owners can permanently delete their account and associated business, order, route, and customer records anytime from Settings &gt; Privacy &amp; Account Deletion.</p>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
