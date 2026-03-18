import { useState, useEffect, useCallback } from 'react';
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import { credentialsReady, callMcpTool } from './api';
import './App.css';

// ─── Types ────────────────────────────────────────────────────────────────────

interface RevenueRow {
  'Reporting Date': number;
  'DR_ACC_L1.5': string;
  Amount: number;
}

interface MonthlyPoint {
  month: string;
  timestamp: number;
  actuals: number;
  forecast: number;
}

interface CategoryTotal {
  name: string;
  total: number;
}

type DrillLevel = 'overview' | 'monthly';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const decodeHtml = (s: string): string => {
  const txt = document.createElement('textarea');
  txt.innerHTML = s;
  return txt.value;
};

const formatCurrency = (v: number): string => {
  if (Math.abs(v) >= 1_000_000) return `$${(v / 1_000_000).toFixed(1)}M`;
  if (Math.abs(v) >= 1_000) return `$${(v / 1_000).toFixed(0)}K`;
  return `$${v.toFixed(0)}`;
};

const toMonthLabel = (ts: number): string => {
  const d = new Date(ts * 1000);
  return d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
};

const tsYear = (ts: number): number => new Date(ts * 1000).getFullYear();

// ─── Mock data ────────────────────────────────────────────────────────────────

const MOCK_MONTHS = Array.from({ length: 24 }, (_, i) => {
  const d = new Date(2023, i, 28);
  return Math.floor(d.getTime() / 1000);
});

const buildMockData = (): RevenueRow[] =>
  MOCK_MONTHS.map((ts) => ({
    'Reporting Date': ts,
    'DR_ACC_L1.5': 'Revenues',
    Amount: 2_000_000 + Math.random() * 800_000,
  }));

// ─── Color palette ────────────────────────────────────────────────────────────

const COLORS = [
  '#3b82f6',
  '#10b981',
  '#6366f1',
  '#f59e0b',
  '#06b6d4',
  '#8b5cf6',
  '#ec4899',
  '#14b8a6',
];

// ─── Custom Tooltip ───────────────────────────────────────────────────────────

interface TooltipPayload {
  name: string;
  value: number;
  color: string;
}

const CustomTooltip = ({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipPayload[];
  label?: string;
}) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="custom-tooltip">
      <p className="tooltip-label">{label}</p>
      {payload.map((p, i) => (
        <p key={i} style={{ color: p.color }}>
          {p.name}: {formatCurrency(p.value)}
        </p>
      ))}
    </div>
  );
};

// ─── Main App ─────────────────────────────────────────────────────────────────

export default function App() {
  const [loading, setLoading] = useState(true);
  const [usingMock, setUsingMock] = useState(false);

  // Data
  const [actualsRows, setActualsRows] = useState<RevenueRow[]>([]);
  const [forecastRows, setForecastRows] = useState<RevenueRow[]>([]);

  // Navigation
  const [drillLevel, setDrillLevel] = useState<DrillLevel>('overview');

  // Filters
  const [selectedYear, setSelectedYear] = useState<string>('All Years');
  const [scenario, setScenario] = useState<'both' | 'actuals' | 'forecast'>('both');

  // ── Fetch data ───────────────────────────────────────────────────────────────

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      await credentialsReady;

      const fetchScenario = async (scenarioName: string): Promise<RevenueRow[]> => {
        const result = await callMcpTool('aggregate_table_data', {
          table_id: '16528',
          dimensions: ['Reporting Date', 'DR_ACC_L1.5'],
          metrics: [{ field: 'Amount', agg: 'SUM' }],
          filters: [
            { name: 'Scenario', values: [scenarioName], is_excluded: false },
            { name: 'DR_ACC_L0', values: ['P&L'], is_excluded: false },
            { name: 'DR_ACC_L1.5', values: ['Revenues'], is_excluded: false },
          ],
        }) as RevenueRow[];
        return Array.isArray(result) ? result : [];
      };

      const [act, fcast] = await Promise.all([
        fetchScenario('Actuals'),
        fetchScenario('Forecast'),
      ]);

      setActualsRows(act);
      setForecastRows(fcast);
      setUsingMock(false);
    } catch (err) {
      console.error('API error, using mock data:', err);
      setActualsRows(buildMockData());
      setForecastRows(buildMockData().map((r) => ({ ...r, Amount: r.Amount * 1.05 })));
      setUsingMock(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // ── Derived data ──────────────────────────────────────────────────────────────

  const availableYears = Array.from(
    new Set(actualsRows.map((r) => tsYear(r['Reporting Date'])))
  ).sort();

  const filterByYear = (rows: RevenueRow[]): RevenueRow[] => {
    if (selectedYear === 'All Years') return rows;
    const yr = parseInt(selectedYear, 10);
    return rows.filter((r) => tsYear(r['Reporting Date']) === yr);
  };

  const filteredActuals = filterByYear(actualsRows);
  const filteredForecast = filterByYear(forecastRows);

  const buildMonthlyMap = (rows: RevenueRow[]): Map<number, number> => {
    const m = new Map<number, number>();
    rows.forEach((r) => {
      const ts = r['Reporting Date'];
      m.set(ts, (m.get(ts) ?? 0) + r.Amount);
    });
    return m;
  };

  const actualsMap = buildMonthlyMap(filteredActuals);
  const forecastMap = buildMonthlyMap(filteredForecast);

  const allTimestamps = Array.from(
    new Set([...actualsMap.keys(), ...forecastMap.keys()])
  ).sort((a, b) => a - b);

  const monthlyData: MonthlyPoint[] = allTimestamps.map((ts) => ({
    month: toMonthLabel(ts),
    timestamp: ts,
    actuals: actualsMap.get(ts) ?? 0,
    forecast: forecastMap.get(ts) ?? 0,
  }));

  const totalActuals = filteredActuals.reduce((s, r) => s + r.Amount, 0);
  const totalForecast = filteredForecast.reduce((s, r) => s + r.Amount, 0);

  const currentYear =
    selectedYear === 'All Years'
      ? (availableYears.length > 0 ? Math.max(...availableYears) : new Date().getFullYear())
      : parseInt(selectedYear, 10);
  const currentYearTotal = actualsRows
    .filter((r) => tsYear(r['Reporting Date']) === currentYear)
    .reduce((s, r) => s + r.Amount, 0);
  const prevYearTotal = actualsRows
    .filter((r) => tsYear(r['Reporting Date']) === currentYear - 1)
    .reduce((s, r) => s + r.Amount, 0);
  const yoyGrowth =
    prevYearTotal > 0 ? ((currentYearTotal - prevYearTotal) / prevYearTotal) * 100 : null;

  const categoryData: CategoryTotal[] = [{ name: decodeHtml('Revenues'), total: totalActuals }];

  const showActuals = scenario === 'both' || scenario === 'actuals';
  const showForecast = scenario === 'both' || scenario === 'forecast';

  // ── Render ────────────────────────────────────────────────────────────────────

  return (
    <div className="app">
      {/* Header */}
      <header className="app-header">
        <div className="header-left">
          <div className="logo-mark">
            <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
              <rect width="28" height="28" rx="6" fill="#3b82f6" />
              <path d="M6 20 L10 13 L14 16 L18 9 L22 12" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
              <circle cx="22" cy="12" r="2" fill="#10b981" />
            </svg>
          </div>
          <div>
            <h1 className="app-title">Revenue Drilldown</h1>
            <p className="app-subtitle">Finance OS · Interactive Analysis</p>
          </div>
        </div>
        <div className="header-controls">
          <select
            className="control-select"
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
          >
            <option value="All Years">All Years</option>
            {availableYears.map((y) => (
              <option key={y} value={String(y)}>{y}</option>
            ))}
          </select>

          <div className="scenario-toggle">
            {(['both', 'actuals', 'forecast'] as const).map((s) => (
              <button
                key={s}
                className={`toggle-btn ${scenario === s ? 'active' : ''}`}
                onClick={() => setScenario(s)}
              >
                {s === 'both' ? 'Both' : s.charAt(0).toUpperCase() + s.slice(1)}
              </button>
            ))}
          </div>
        </div>
      </header>

      {usingMock && (
        <div className="mock-banner">
          Demo mode — showing sample data. Connect to live API for real figures.
        </div>
      )}

      {/* Breadcrumb */}
      <nav className="breadcrumb">
        <button
          className={`crumb ${drillLevel === 'overview' ? 'active' : 'link'}`}
          onClick={() => setDrillLevel('overview')}
        >
          Revenue Overview
        </button>
        {drillLevel === 'monthly' && (
          <>
            <span className="crumb-sep">›</span>
            <span className="crumb active">Monthly Trend</span>
          </>
        )}
      </nav>

      {loading ? (
        <div className="loading-container">
          <div className="spinner" />
          <p>Loading revenue data…</p>
        </div>
      ) : (
        <main className="main-content">
          {/* Summary cards */}
          <div className="cards-row">
            <div className="card">
              <div className="card-icon" style={{ background: 'rgba(59,130,246,0.12)', color: '#3b82f6' }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M11.8 10.9c-2.27-.59-3-1.2-3-2.15 0-1.09 1.01-1.85 2.7-1.85 1.78 0 2.44.85 2.5 2.1h2.21c-.07-1.72-1.12-3.3-3.21-3.81V3h-3v2.16c-1.94.42-3.5 1.68-3.5 3.61 0 2.31 1.91 3.46 4.7 4.13 2.5.6 3 1.48 3 2.41 0 .69-.49 1.79-2.7 1.79-2.06 0-2.87-.92-2.98-2.1h-2.2c.12 2.19 1.76 3.42 3.68 3.83V21h3v-2.15c1.95-.37 3.5-1.5 3.5-3.55 0-2.84-2.43-3.81-4.7-4.4z" />
                </svg>
              </div>
              <div>
                <p className="card-label">Total Revenue (Actuals)</p>
                <p className="card-value">{formatCurrency(totalActuals)}</p>
              </div>
            </div>

            <div className="card">
              <div className="card-icon" style={{ background: 'rgba(16,185,129,0.12)', color: '#10b981' }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M16 6l2.29 2.29-4.88 4.88-4-4L2 16.59 3.41 18l6-6 4 4 6.3-6.29L22 12V6z" />
                </svg>
              </div>
              <div>
                <p className="card-label">Forecast Revenue</p>
                <p className="card-value">{formatCurrency(totalForecast)}</p>
              </div>
            </div>

            <div className="card">
              <div
                className="card-icon"
                style={{
                  background: yoyGrowth !== null && yoyGrowth >= 0 ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)',
                  color: yoyGrowth !== null && yoyGrowth >= 0 ? '#10b981' : '#ef4444',
                }}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                  <path d={yoyGrowth !== null && yoyGrowth >= 0
                    ? "M4 12l1.41 1.41L11 7.83V20h2V7.83l5.58 5.59L20 12l-8-8-8 8z"
                    : "M20 12l-1.41-1.41L13 16.17V4h-2v12.17l-5.58-5.59L4 12l8 8 8-8z"}
                  />
                </svg>
              </div>
              <div>
                <p className="card-label">YoY Growth ({currentYear})</p>
                <p className="card-value" style={{ color: yoyGrowth !== null && yoyGrowth >= 0 ? '#10b981' : '#ef4444' }}>
                  {yoyGrowth !== null ? `${yoyGrowth >= 0 ? '+' : ''}${yoyGrowth.toFixed(1)}%` : 'N/A'}
                </p>
              </div>
            </div>

            <div className="card">
              <div className="card-icon" style={{ background: 'rgba(99,102,241,0.12)', color: '#6366f1' }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M17 12h-5v5h5v-5zM16 1v2H8V1H6v2H5c-1.11 0-1.99.9-1.99 2L3 19c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2h-1V1h-2zm3 18H5V8h14v11z" />
                </svg>
              </div>
              <div>
                <p className="card-label">Months of Data</p>
                <p className="card-value">{monthlyData.length}</p>
              </div>
            </div>
          </div>

          {/* Overview level */}
          {drillLevel === 'overview' && (
            <div className="charts-section fade-in">
              <div className="chart-card">
                <div className="chart-header">
                  <div>
                    <h2 className="chart-title">Revenue Trend</h2>
                    <p className="chart-subtitle">
                      {selectedYear === 'All Years' ? 'All periods' : selectedYear} ·{' '}
                      {scenario === 'both' ? 'Actuals vs Forecast' : scenario.charAt(0).toUpperCase() + scenario.slice(1)}
                    </p>
                  </div>
                  <button className="drilldown-btn" onClick={() => setDrillLevel('monthly')}>
                    View Monthly Detail →
                  </button>
                </div>
                <ResponsiveContainer width="100%" height={320}>
                  <AreaChart data={monthlyData} margin={{ top: 10, right: 20, left: 10, bottom: 0 }}>
                    <defs>
                      <linearGradient id="actualsGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="forecastGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#6b7280' }} />
                    <YAxis tickFormatter={(v: number) => formatCurrency(v)} tick={{ fontSize: 11, fill: '#6b7280' }} width={80} />
                    <Tooltip content={<CustomTooltip />} />
                    <Legend />
                    {showActuals && (
                      <Area type="monotone" dataKey="actuals" name="Actuals" stroke="#3b82f6" strokeWidth={2} fill="url(#actualsGrad)" dot={false} activeDot={{ r: 5 }} />
                    )}
                    {showForecast && (
                      <Area type="monotone" dataKey="forecast" name="Forecast" stroke="#10b981" strokeWidth={2} strokeDasharray="5 4" fill="url(#forecastGrad)" dot={false} activeDot={{ r: 5 }} />
                    )}
                  </AreaChart>
                </ResponsiveContainer>
              </div>

              <div className="chart-card">
                <div className="chart-header">
                  <div>
                    <h2 className="chart-title">Revenue Categories</h2>
                    <p className="chart-subtitle">Click to drill down into monthly detail</p>
                  </div>
                </div>
                <ResponsiveContainer width="100%" height={160}>
                  <BarChart
                    data={categoryData}
                    layout="vertical"
                    margin={{ top: 5, right: 20, left: 10, bottom: 5 }}
                    onClick={() => setDrillLevel('monthly')}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" horizontal={false} />
                    <XAxis type="number" tickFormatter={(v: number) => formatCurrency(v)} tick={{ fontSize: 11, fill: '#6b7280' }} />
                    <YAxis type="category" dataKey="name" tick={{ fontSize: 12, fill: '#374151', fontWeight: 500 }} width={80} />
                    <Tooltip content={<CustomTooltip />} />
                    <Bar dataKey="total" name="Total" radius={[0, 4, 4, 0]} cursor="pointer">
                      {categoryData.map((_, i) => (
                        <Cell key={i} fill={COLORS[i % COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Monthly drilldown level */}
          {drillLevel === 'monthly' && (
            <div className="charts-section fade-in">
              <div className="chart-card">
                <div className="chart-header">
                  <div>
                    <h2 className="chart-title">Monthly Revenue Breakdown</h2>
                    <p className="chart-subtitle">
                      {selectedYear === 'All Years' ? 'All periods' : selectedYear} · Actuals vs Forecast
                    </p>
                  </div>
                  <button className="back-btn" onClick={() => setDrillLevel('overview')}>
                    ← Back to Overview
                  </button>
                </div>
                <ResponsiveContainer width="100%" height={380}>
                  <BarChart data={monthlyData} margin={{ top: 10, right: 20, left: 10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#6b7280' }} />
                    <YAxis tickFormatter={(v: number) => formatCurrency(v)} tick={{ fontSize: 11, fill: '#6b7280' }} width={80} />
                    <Tooltip content={<CustomTooltip />} />
                    <Legend />
                    {showActuals && (
                      <Bar dataKey="actuals" name="Actuals" fill="#3b82f6" radius={[3, 3, 0, 0]} />
                    )}
                    {showForecast && (
                      <Bar dataKey="forecast" name="Forecast" fill="#10b981" radius={[3, 3, 0, 0]} opacity={0.8} />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="chart-card">
                <div className="chart-header">
                  <h2 className="chart-title">Monthly Detail Table</h2>
                </div>
                <div className="table-wrapper">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Month</th>
                        {showActuals && <th>Actuals</th>}
                        {showForecast && <th>Forecast</th>}
                        {showActuals && showForecast && <th>Variance</th>}
                        {showActuals && showForecast && <th>Var %</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {monthlyData.map((row, i) => {
                        const variance = row.actuals - row.forecast;
                        const varPct = row.forecast > 0 ? (variance / row.forecast) * 100 : 0;
                        return (
                          <tr key={i}>
                            <td className="month-cell">{row.month}</td>
                            {showActuals && <td className="num-cell">{formatCurrency(row.actuals)}</td>}
                            {showForecast && <td className="num-cell">{formatCurrency(row.forecast)}</td>}
                            {showActuals && showForecast && (
                              <td className={`num-cell ${variance >= 0 ? 'positive' : 'negative'}`}>
                                {variance >= 0 ? '+' : ''}{formatCurrency(variance)}
                              </td>
                            )}
                            {showActuals && showForecast && (
                              <td className={`num-cell ${varPct >= 0 ? 'positive' : 'negative'}`}>
                                {varPct >= 0 ? '+' : ''}{varPct.toFixed(1)}%
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td className="total-label">Total</td>
                        {showActuals && <td className="num-cell total">{formatCurrency(totalActuals)}</td>}
                        {showForecast && <td className="num-cell total">{formatCurrency(totalForecast)}</td>}
                        {showActuals && showForecast && (
                          <td className={`num-cell total ${totalActuals - totalForecast >= 0 ? 'positive' : 'negative'}`}>
                            {totalActuals - totalForecast >= 0 ? '+' : ''}{formatCurrency(totalActuals - totalForecast)}
                          </td>
                        )}
                        {showActuals && showForecast && (
                          <td className={`num-cell total ${totalActuals - totalForecast >= 0 ? 'positive' : 'negative'}`}>
                            {totalForecast > 0
                              ? `${((totalActuals - totalForecast) / totalForecast * 100) >= 0 ? '+' : ''}${((totalActuals - totalForecast) / totalForecast * 100).toFixed(1)}%`
                              : 'N/A'}
                          </td>
                        )}
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </div>
          )}
        </main>
      )}

      <footer className="app-footer">
        <span>{decodeHtml('Revenue Drilldown &mdash; Datarails Finance OS')}</span>
        <span className={`data-badge ${usingMock ? 'mock' : 'live'}`}>
          {usingMock ? 'Demo Data' : 'Live Data'}
        </span>
      </footer>
    </div>
  );
}
