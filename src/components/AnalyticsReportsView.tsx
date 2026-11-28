import { useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import { Download, FileText, Leaf, Printer } from 'lucide-react';
import { apiFetch, downloadCsvContent } from '../lib/api';

export function AnalyticsReportsView({ initialMode = 'analytics' }: { initialMode?: 'analytics' | 'reports' }) {
  const [tab, setTab] = useState<'analytics' | 'reports'>(initialMode);
  const [data, setData] = useState<any>(null);
  const [reportType, setReportType] = useState('daily');
  const [reportData, setReportData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setTab(initialMode);
  }, [initialMode]);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      apiFetch('/api/analytics'),
      apiFetch(`/api/reports/data?type=${reportType}`),
    ])
      .then(([a, r]) => {
        setData(a);
        setReportData(r);
      })
      .finally(() => setLoading(false));
  }, [reportType]);

  const handleExportReportCsv = () => {
    if (!reportData) return;
    const routes = reportData.routes || [];
    const header = 'RouteCode,Name,Goal,Status,Stops,DistanceKm,BaselineCostINR,OptimizedCostINR,SavingsINR,UtilizationPct';
    const lines = routes.map((r: any) =>
      [
        r.route_code,
        `"${String(r.name || '').replace(/"/g, '""')}"`,
        r.optimization_goal,
        r.status,
        r.stops_count,
        r.total_distance_km,
        Math.round(r.baseline_cost_inr || 0),
        Math.round(r.estimated_cost_inr || 0),
        Math.round(r.estimated_savings_inr || 0),
        r.utilization_pct,
      ].join(',')
    );
    downloadCsvContent(`ruralflow-${reportType}-report.csv`, [header, ...lines].join('\n'));
  };

  if (loading || !data) {
    return <div className="h-80 rounded-xl bg-white border border-slate-200 animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Business Analytics, Sustainability & Reports</h1>
          <p className="text-sm text-slate-500">Live financial, fleet, and environmental performance derived from database records.</p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setTab('analytics')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${tab === 'analytics' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
          >
            Analytics & Impact
          </button>
          <button
            type="button"
            onClick={() => setTab('reports')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${tab === 'reports' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
          >
            Reports (PDF / CSV)
          </button>
        </div>
      </div>

      {tab === 'analytics' ? (
        <div className="space-y-6">
          {/* Cost & Sustainability Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs text-slate-500">Cost per Delivery</div>
              <div className="text-2xl font-bold font-mono-num text-slate-900 mt-1">₹{data.costSummary.costPerDeliveryInr}</div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs text-slate-500">Cost per Kilometer</div>
              <div className="text-2xl font-bold font-mono-num text-slate-900 mt-1">₹{data.costSummary.costPerKmInr}</div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs text-slate-500">Total Estimated Savings</div>
              <div className="text-2xl font-bold font-mono-num text-emerald-800 mt-1">₹{data.costSummary.totalSavingsInr.toLocaleString('en-IN')}</div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs text-slate-500">Trips Avoided</div>
              <div className="text-2xl font-bold font-mono-num text-slate-900 mt-1">{data.sustainability.tripsAvoided}</div>
            </div>
          </div>

          {/* Sustainability Section */}
          <div className="bg-emerald-900 text-white rounded-xl p-6 space-y-3">
            <div className="flex items-center gap-2 text-emerald-200 text-xs font-semibold">
              <Leaf className="w-4 h-4" /> Environmental Impact (Estimates)
            </div>
            <div className="grid sm:grid-cols-3 gap-4">
              <div>
                <div className="text-xs text-emerald-200">Estimated Distance Saved</div>
                <div className="text-2xl font-bold font-mono-num">{data.sustainability.distanceSavedKm} km</div>
              </div>
              <div>
                <div className="text-xs text-emerald-200">Estimated Fuel Saved</div>
                <div className="text-2xl font-bold font-mono-num">{data.sustainability.estimatedFuelSavedLiters} Liters</div>
              </div>
              <div>
                <div className="text-xs text-emerald-200">Estimated CO2 Avoided</div>
                <div className="text-2xl font-bold font-mono-num">{data.sustainability.estimatedCo2AvoidedKg} kg</div>
              </div>
            </div>
            <p className="text-xs text-emerald-100/90 pt-1">
              Note: {data.sustainability.assumptionsNote} These are estimates based on configured assumptions, not exact tailpipe measurements.
            </p>
          </div>

          {/* Charts */}
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h2 className="text-base font-bold text-slate-900 mb-4">Baseline vs AI Optimized Route Cost (₹)</h2>
              {data.routeChartData.length === 0 ? (
                <p className="text-sm text-slate-500 py-12 text-center">Generate routes to view cost comparisons.</p>
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.routeChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="baselineCost" name="Baseline Cost (₹)" fill="#94A3B8" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="optimizedCost" name="Optimized Cost (₹)" fill="#15803D" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h2 className="text-base font-bold text-slate-900 mb-4">Orders & Cargo Weight by Village</h2>
              {data.villageBreakdown.length === 0 ? (
                <p className="text-sm text-slate-500 py-12 text-center">Add orders to inspect village distribution.</p>
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.villageBreakdown}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="village" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 12 }} />
                      <Tooltip />
                      <Bar dataKey="weightKg" name="Cargo Weight (kg)" fill="#0F766E" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Driver & Vehicle Tables */}
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h2 className="text-base font-bold text-slate-900 mb-3">Driver Performance</h2>
              <div className="divide-y divide-slate-100 text-xs">
                {data.driverPerformance.map((d: any) => (
                  <div key={d.id} className="py-2.5 flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-slate-900">{d.name}</div>
                      <div className="text-slate-500">{d.vehicle_name || 'Unassigned'}</div>
                    </div>
                    <div className="text-right font-mono-num">
                      <div className="font-semibold text-emerald-800">{d.on_time_rate}% on-time</div>
                      <div className="text-slate-500">{d.completed_deliveries} deliveries · ~{d.avg_delivery_min}m avg</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h2 className="text-base font-bold text-slate-900 mb-3">Vehicle Utilization</h2>
              <div className="divide-y divide-slate-100 text-xs">
                {data.vehicleAnalytics.map((v: any) => (
                  <div key={v.id} className="py-2.5 flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-slate-900">{v.name}</div>
                      <div className="text-slate-500 font-mono-num">{v.registration_number} · {v.capacity_kg} kg cap</div>
                    </div>
                    <div className="text-right font-mono-num">
                      <div className="font-semibold text-slate-900">{v.avgUtilizationPct}% avg load</div>
                      <div className="text-slate-500">{v.routesCount} routes</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print border-b border-slate-200 pb-4">
            <div className="flex items-center gap-3">
              <FileText className="w-5 h-5 text-emerald-800" />
              <select
                value={reportType}
                onChange={(e) => setReportType(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-medium"
              >
                <option value="daily">Daily Delivery Report</option>
                <option value="weekly">Weekly Logistics Report</option>
                <option value="monthly">Monthly Logistics Report</option>
                <option value="cost">Cost & Savings Report</option>
                <option value="driver">Driver Performance Report</option>
                <option value="vehicle">Vehicle Utilization Report</option>
              </select>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={handleExportReportCsv}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <Download className="w-4 h-4" /> Export CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-800 text-white rounded-lg hover:bg-emerald-900 cursor-pointer"
              >
                <Printer className="w-4 h-4" /> Download PDF
              </button>
            </div>
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900 capitalize">{reportType} Logistics Summary</h2>
                <p className="text-xs text-slate-500">
                  {reportData?.business?.name} · {reportData?.business?.location} · Generated {new Date(reportData?.generatedAt).toLocaleString()}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-3">Route</th>
                    <th className="py-2.5 px-3">Vehicle / Driver</th>
                    <th className="py-2.5 px-3 text-right">Stops</th>
                    <th className="py-2.5 px-3 text-right">Distance</th>
                    <th className="py-2.5 px-3 text-right">Optimized Cost</th>
                    <th className="py-2.5 px-3 text-right">Savings</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(reportData?.routes || []).map((r: any) => (
                    <tr key={r.id}>
                      <td className="py-2.5 px-3 font-mono-num font-semibold">{r.route_code} · {r.name}</td>
                      <td className="py-2.5 px-3">{r.vehicle_name || '-'} / {r.driver_name || '-'}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num">{r.stops_count}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num">{r.total_distance_km} km</td>
                      <td className="py-2.5 px-3 text-right font-mono-num">₹{Math.round(r.estimated_cost_inr)}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-emerald-800 font-semibold">₹{Math.round(r.estimated_savings_inr)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
