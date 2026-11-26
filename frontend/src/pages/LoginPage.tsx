import React, { useState } from "react";
import { ShieldCheck, Smartphone, Factory, FileSpreadsheet, TrendingUp, UserCheck } from "lucide-react";
import { apiRequest, setAuthSession } from "../api/client";
import { User } from "../types";

interface Props {
  onLoginSuccess: (user: User) => void;
}

const DEMO_ACCOUNTS = [
  {
    username: "salesman_a",
    title: "Salesman A (Mobile)",
    subtitle: "Retailer A orders • Tamil Nadu",
    icon: <Smartphone className="w-4 h-4 text-sky-600" />,
    badge: "Mobile Field",
  },
  {
    username: "salesman_b",
    title: "Salesman B (Mobile)",
    subtitle: "Distributor B orders • Karnataka",
    icon: <Smartphone className="w-4 h-4 text-sky-600" />,
    badge: "Mobile Field",
  },
  {
    username: "admin",
    title: "Factory Admin",
    subtitle: "Verify, GST Invoice, Dispatch, Payments",
    icon: <UserCheck className="w-4 h-4 text-brand-600" />,
    badge: "Desktop Admin",
  },
  {
    username: "production",
    title: "Production Supervisor",
    subtitle: "Purchases, BOM Runs, Yield & Costing",
    icon: <Factory className="w-4 h-4 text-amber-600" />,
    badge: "Floor Tablet",
  },
  {
    username: "auditor",
    title: "External Auditor",
    subtitle: "Read-only Monthly Reports & Exports",
    icon: <FileSpreadsheet className="w-4 h-4 text-purple-600" />,
    badge: "Read-Only",
  },
  {
    username: "owner",
    title: "Factory Owner",
    subtitle: "Live KPIs, Variance Alerts & Margins",
    icon: <TrendingUp className="w-4 h-4 text-emerald-600" />,
    badge: "Executive",
  },
];

export function LoginPage({ onLoginSuccess }: Props) {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("demo123");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function doLogin(u: string, p: string) {
    setError(null);
    setLoading(true);
    try {
      const data = await apiRequest<{ access_token: string; user: User }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: u, password: p }),
      });
      setAuthSession(data.access_token, data.user);
      onLoginSuccess(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    doLogin(username, password);
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-orange-50 via-slate-50 to-amber-50 flex items-center justify-center p-4">
      <div className="max-w-4xl w-full grid md:grid-cols-2 gap-6 items-stretch">
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 sm:p-8 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2.5 mb-4">
              <div className="w-10 h-10 rounded-xl bg-brand-600 text-white font-bold flex items-center justify-center text-lg">
                KS
              </div>
              <div>
                <h1 className="text-xl font-bold text-slate-900">Kaveri Traditional Snacks</h1>
                <p className="text-xs text-slate-500">Order-to-Audit Manufacturing ERP</p>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Username</label>
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                  required
                />
              </div>

              {error && (
                <div className="rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs px-3 py-2">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-brand-600 hover:bg-brand-700 text-white font-semibold py-2.5 rounded-lg text-sm transition disabled:opacity-60"
              >
                {loading ? "Signing in..." : "Sign In"}
              </button>
            </form>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Demo password for all seeded roles: <code className="bg-slate-100 px-1.5 py-0.5 rounded font-mono">demo123</code></span>
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 sm:p-8">
          <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide mb-1">
            Quick Role Login (Section 3 & 5)
          </h2>
          <p className="text-xs text-slate-500 mb-4">
            Click any role below to inspect role-specific screens and run the benchmark scenario:
          </p>

          <div className="grid grid-cols-1 gap-2.5">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.username}
                onClick={() => doLogin(acc.username, "demo123")}
                disabled={loading}
                className="flex items-center justify-between p-3 rounded-xl border border-slate-200 hover:border-brand-400 hover:bg-orange-50/40 text-left transition group"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-slate-100 group-hover:bg-white flex items-center justify-center border border-slate-200">
                    {acc.icon}
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{acc.title}</div>
                    <div className="text-xs text-slate-500">{acc.subtitle}</div>
                  </div>
                </div>
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                  {acc.badge}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
