import { Component, useEffect, useState, type ReactNode } from 'react';
import {
  BarChart3,
  Bell,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Package,
  Route,
  Search,
  Settings,
  Shield,
  Smartphone,
  Sparkles,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import { apiFetch, setAuthToken } from './lib/api';
import { auth, signOutFirebase } from './lib/firebase';
import { ensureWorkspaceForFirebaseUser } from './lib/firestoreApi';
import { LandingPage } from './components/LandingPage';
import { AuthView } from './components/AuthView';
import { OnboardingWizard } from './components/OnboardingWizard';
import { DashboardHome } from './components/DashboardHome';
import { OrdersView } from './components/OrdersView';
import { OptimizationView } from './components/OptimizationView';
import { RoutesTrackingView } from './components/RoutesTrackingView';
import { DriverPortalView } from './components/DriverPortalView';
import { FleetAndCustomersView } from './components/FleetAndCustomersView';
import { AnalyticsReportsView } from './components/AnalyticsReportsView';
import { CopilotDrawer } from './components/CopilotDrawer';
import {
  HelpSupportView,
  NotificationsView,
  PlatformAdminView,
  SettingsView,
} from './components/SettingsAdminHelpView';
import type { Business, NotificationItem, User } from './types';

class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h1 className="text-lg font-bold text-slate-900">Something went wrong</h1>
            <p className="text-xs text-slate-600 break-words">
              A workspace sync error occurred. Reload to reconnect to your account.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              Reload RuralFlow AI
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <RuralFlowApp />
    </AppErrorBoundary>
  );
}

function RuralFlowApp() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [business, setBusiness] = useState<Business | null>(null);
  const [authMode, setAuthMode] = useState<'landing' | 'login' | 'signup'>('landing');

  // Navigation & Shell State
  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  // Global Search
  const [globalQuery, setGlobalQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any>(null);

  const loadWorkspace = async () => {
    try {
      if (auth.currentUser) {
        await ensureWorkspaceForFirebaseUser(auth.currentUser);
      }
      const me = await apiFetch<{ user: User }>('/api/auth/me');
      setUser(me.user);
      if (me.user.role === 'driver') {
        setActiveTab('driver_portal');
      }
      const [bizRes, ntfRes] = await Promise.all([
        apiFetch<{ business: Business }>('/api/business').catch(() => null),
        apiFetch<{ notifications: NotificationItem[] }>('/api/notifications').catch(() => ({ notifications: [] })),
      ]);
      if (bizRes?.business) setBusiness(bizRes.business);
      setUnreadCount((ntfRes.notifications || []).filter((n) => !n.is_read).length);
    } catch {
      setUser(null);
      setBusiness(null);
    } finally {
      setBooting(false);
    }
  };

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async () => {
      if (!active) return;
      await loadWorkspace();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const trimmed = globalQuery.trim();
    if (!trimmed) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(() => {
      apiFetch(`/api/search?q=${encodeURIComponent(trimmed)}`)
        .then((res) => setSearchResults(res))
        .catch(() => {});
    }, 220);
    return () => clearTimeout(timer);
  }, [globalQuery]);

  const handleLogout = async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    await signOutFirebase().catch(() => {});
    setAuthToken(null);
    setUser(null);
    setBusiness(null);
    setAuthMode('landing');
  };

  if (booting) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm font-medium text-slate-600">Loading RuralFlow AI...</div>
      </div>
    );
  }

  if (!user) {
    if (authMode === 'landing') {
      return <LandingPage onNavigateAuth={(mode) => setAuthMode(mode)} />;
    }
    return (
      <AuthView
        initialMode={authMode}
        onBack={() => setAuthMode('landing')}
        onAuthenticated={async (loggedInUser) => {
          setUser(loggedInUser);
          await loadWorkspace();
        }}
      />
    );
  }

  // Show 7-step onboarding wizard for new owners before dashboard
  if (business && business.onboarding_completed === 0 && user.role === 'owner') {
    return (
      <OnboardingWizard
        business={business}
        onComplete={async () => {
          await loadWorkspace();
          setActiveTab('dashboard');
        }}
      />
    );
  }

  const canManage = user.role === 'owner' || user.role === 'dispatcher';
  const canEditOrders = user.role === 'owner' || user.role === 'dispatcher' || user.role === 'staff';

  const navItems = [
    ...(user.role !== 'driver' ? [{ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }] : []),
    ...(user.role !== 'driver' ? [{ id: 'orders', label: 'Orders', icon: Package }] : []),
    ...(canManage ? [{ id: 'optimize', label: 'AI Optimization', icon: Route }] : []),
    ...(user.role !== 'driver' ? [{ id: 'routes', label: 'Routes & Tracking', icon: MapPin }] : []),
    { id: 'driver_portal', label: 'Driver App', icon: Smartphone },
    ...(user.role !== 'driver' ? [{ id: 'drivers', label: 'Drivers', icon: Users }] : []),
    ...(user.role !== 'driver' ? [{ id: 'vehicles', label: 'Vehicles', icon: Truck }] : []),
    ...(user.role !== 'driver' ? [{ id: 'customers', label: 'Customers', icon: Users }] : []),
    ...(user.role !== 'driver' ? [{ id: 'addresses', label: 'Rural Addresses', icon: MapPin }] : []),
    ...(user.role !== 'driver' ? [{ id: 'analytics', label: 'Analytics', icon: BarChart3 }] : []),
    { id: 'notifications', label: 'Notifications', icon: Bell },
    ...(user.role !== 'driver' ? [{ id: 'reports', label: 'Reports', icon: BarChart3 }] : []),
    { id: 'settings', label: 'Settings', icon: Settings },
    { id: 'help', label: 'Help & Support', icon: HelpCircle },
    { id: 'admin', label: 'Platform Admin', icon: Shield },
  ];

  const renderMainContent = () => {
    switch (activeTab) {
      case 'dashboard':
        return <DashboardHome onNavigate={setActiveTab} onOpenCopilot={() => setCopilotOpen(true)} />;
      case 'orders':
        return <OrdersView canEdit={canEditOrders} />;
      case 'optimize':
        return <OptimizationView onRouteCreated={() => setActiveTab('routes')} />;
      case 'routes':
        return <RoutesTrackingView canManage={canManage} />;
      case 'driver_portal':
        return <DriverPortalView user={user} />;
      case 'drivers':
        return <FleetAndCustomersView initialSection="drivers" canEdit={canManage} />;
      case 'vehicles':
        return <FleetAndCustomersView initialSection="vehicles" canEdit={canManage} />;
      case 'customers':
        return <FleetAndCustomersView initialSection="customers" canEdit={canEditOrders} />;
      case 'addresses':
        return <FleetAndCustomersView initialSection="addresses" canEdit={canEditOrders} />;
      case 'analytics':
        return <AnalyticsReportsView initialMode="analytics" />;
      case 'reports':
        return <AnalyticsReportsView initialMode="reports" />;
      case 'notifications':
        return <NotificationsView />;
      case 'settings':
        return <SettingsView user={user} onAccountDeleted={handleLogout} />;
      case 'help':
        return <HelpSupportView />;
      case 'admin':
        return <PlatformAdminView />;
      default:
        return <DashboardHome onNavigate={setActiveTab} onOpenCopilot={() => setCopilotOpen(true)} />;
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex flex-col bg-white border-r border-slate-200 transition-all duration-200 shrink-0 no-print ${
          sidebarCollapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        <div className="h-16 px-4 border-b border-slate-200 flex items-center justify-between">
          {!sidebarCollapsed && (
            <span className="text-lg font-bold tracking-tight text-slate-900 font-display whitespace-nowrap">
              RuralFlow AI
            </span>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-2.5 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                title={sidebarCollapsed ? item.label : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-emerald-50 text-emerald-900 font-semibold'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-emerald-800' : 'text-slate-500'}`} />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200">
          {!sidebarCollapsed && (
            <div className="px-2 pb-2 text-xs">
              <div className="font-semibold text-slate-900 truncate">{user.fullName}</div>
              <div className="text-slate-500 capitalize">{user.role}</div>
            </div>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Slide-Over Sidebar */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-slate-900/50 flex">
          <div className="w-72 bg-white h-full flex flex-col">
            <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-bold text-slate-900 font-display">RuralFlow AI</span>
              <button type="button" onClick={() => setMobileNavOpen(false)} className="p-2 text-slate-500">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg text-sm font-medium ${
                      activeTab === item.id ? 'bg-emerald-50 text-emerald-900 font-semibold' : 'text-slate-700'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200">
              <button type="button" onClick={handleLogout} className="w-full flex items-center gap-2 text-sm text-red-700 font-medium py-2">
                <LogOut className="w-4 h-4" /> Sign Out
              </button>
            </div>
          </div>
          <div className="flex-1" onClick={() => setMobileNavOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Workspace Top Header */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30 no-print">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="relative max-w-md w-full">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={globalQuery}
                onChange={(e) => setGlobalQuery(e.target.value)}
                placeholder="Search orders, villages, customers, drivers..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-emerald-700"
              />
              {searchResults && (
                <div className="absolute left-0 right-0 top-11 bg-white border border-slate-200 rounded-xl shadow-lg p-3 z-50 max-h-80 overflow-y-auto text-xs space-y-2">
                  <div className="flex items-center justify-between text-slate-400 pb-1 border-b border-slate-100">
                    <span>Search Results</span>
                    <button type="button" onClick={() => setGlobalQuery('')} className="hover:text-slate-800">Close</button>
                  </div>
                  {searchResults.orders?.map((o: any) => (
                    <button key={o.id} type="button" onClick={() => { setActiveTab('orders'); setGlobalQuery(''); }} className="w-full text-left py-1.5 hover:bg-slate-50 px-2 rounded flex justify-between">
                      <span><strong>{o.order_code}</strong> · {o.customer_name} ({o.village})</span>
                      <span className="capitalize text-slate-500">{o.status}</span>
                    </button>
                  ))}
                  {searchResults.routes?.map((r: any) => (
                    <button key={r.id} type="button" onClick={() => { setActiveTab('routes'); setGlobalQuery(''); }} className="w-full text-left py-1.5 hover:bg-slate-50 px-2 rounded flex justify-between">
                      <span><strong>{r.route_code}</strong> · {r.name}</span>
                      <span className="capitalize text-slate-500">{r.status}</span>
                    </button>
                  ))}
                  {searchResults.drivers?.map((d: any) => (
                    <button key={d.id} type="button" onClick={() => { setActiveTab('drivers'); setGlobalQuery(''); }} className="w-full text-left py-1.5 hover:bg-slate-50 px-2 rounded flex justify-between">
                      <span>Driver: <strong>{d.name}</strong></span>
                      <span className="text-slate-500">{d.phone}</span>
                    </button>
                  ))}
                  {searchResults.orders?.length === 0 &&
                    searchResults.routes?.length === 0 &&
                    searchResults.drivers?.length === 0 && (
                      <div className="text-slate-500 py-2">No matching records found.</div>
                    )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCopilotOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Copilot</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('notifications')}
              className="relative p-2 text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 bg-emerald-800 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {renderMainContent()}
        </main>
      </div>

      {/* Mobile Bottom Nav Bar for Drivers */}
      {user.role === 'driver' && (
        <div className="fixed bottom-0 left-0 right-0 z-40 lg:hidden bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-3 h-16 no-print">
          <button type="button" onClick={() => setActiveTab('driver_portal')} className={`flex flex-col items-center justify-center text-[11px] font-medium ${activeTab === 'driver_portal' ? 'text-emerald-800' : 'text-slate-500'}`}>
            <Smartphone className="w-5 h-5 mb-0.5" /> Deliveries
          </button>
          <button type="button" onClick={() => setActiveTab('notifications')} className={`flex flex-col items-center justify-center text-[11px] font-medium ${activeTab === 'notifications' ? 'text-emerald-800' : 'text-slate-500'}`}>
            <Bell className="w-5 h-5 mb-0.5" /> Alerts
          </button>
          <button type="button" onClick={() => setActiveTab('settings')} className={`flex flex-col items-center justify-center text-[11px] font-medium ${activeTab === 'settings' ? 'text-emerald-800' : 'text-slate-500'}`}>
            <Settings className="w-5 h-5 mb-0.5" /> Settings
          </button>
        </div>
      )}

      <CopilotDrawer open={copilotOpen} onClose={() => setCopilotOpen(false)} />
    </div>
  );
}
