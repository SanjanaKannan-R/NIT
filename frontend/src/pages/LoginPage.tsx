import React, { useState } from "react";
import {
  ArrowRight,
  Eye,
  EyeOff,
  Factory,
  FileSpreadsheet,
  Lock,
  ShieldCheck,
  Smartphone,
  TrendingUp,
  UserCheck,
} from "lucide-react";
import { apiRequest, setAuthSession } from "../api/client";
import { User } from "../types";

interface Props {
  onLoginSuccess: (user: User) => void;
}

const DEMO_ACCOUNTS = [
  {
    username: "salesman_a",
    title: "Salesman A (Mobile PWA)",
    subtitle: "Retailer A orders • Tamil Nadu (Intra-State)",
    icon: <Smartphone className="w-4 h-4 text-sky-600" />,
    badge: "Mobile Field",
    accent: "bg-sky-50 border-sky-200 text-sky-700",
  },
  {
    username: "salesman_b",
    title: "Salesman B (Mobile PWA)",
    subtitle: "Distributor B orders • Karnataka (Inter-State)",
    icon: <Smartphone className="w-4 h-4 text-sky-600" />,
    badge: "Mobile Field",
    accent: "bg-sky-50 border-sky-200 text-sky-700",
  },
  {
    username: "admin",
    title: "Factory Admin",
    subtitle: "Verify Stock, GST Invoice, FEFO Dispatch & Payments",
    icon: <UserCheck className="w-4 h-4 text-brand-600" />,
    badge: "Desktop Admin",
    accent: "bg-orange-50 border-orange-200 text-brand-700",
  },
  {
    username: "production",
    title: "Production Supervisor",
    subtitle: "RM Purchases, BOM Runs, Variance & Costing",
    icon: <Factory className="w-4 h-4 text-amber-600" />,
    badge: "Floor Tablet",
    accent: "bg-amber-50 border-amber-200 text-amber-800",
  },
  {
    username: "auditor",
    title: "External Auditor",
    subtitle: "Read-Only Reports, GSTR-1/3B & Exports",
    icon: <FileSpreadsheet className="w-4 h-4 text-violet-600" />,
    badge: "Read-Only",
    accent: "bg-violet-50 border-violet-200 text-violet-700",
  },
  {
    username: "owner",
    title: "Factory Owner",
    subtitle: "Executive KPIs, Alerts, Margins & Planning",
    icon: <TrendingUp className="w-4 h-4 text-emerald-600" />,
    badge: "Executive",
    accent: "bg-emerald-50 border-emerald-200 text-emerald-700",
  },
];

export function LoginPage({ onLoginSuccess }: Props) {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("demo123");
  const [showPw, setShowPw] = useState(false);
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
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-orange-950 flex items-center justify-center p-4 sm:p-6">
      <div className="max-w-5xl w-full grid lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Brand & Form */}
        <div className="lg:col-span-5 bg-white rounded-3xl shadow-2xl p-6 sm:p-8 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3 mb-5">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white font-extrabold flex items-center justify-center text-lg shadow-md">
                KS
              </div>
              <div>
                <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">Kaveri Traditional Snacks</h1>
                <p className="text-xs text-slate-500">Order-to-Audit Manufacturing ERP • Tamil Nadu</p>
              </div>
            </div>

            <div className="mb-6 rounded-2xl bg-gradient-to-r from-orange-50 to-amber-50 border border-orange-200/80 p-3.5">
              <div className="text-[11px] font-bold uppercase tracking-wide text-brand-700 mb-1.5">
                Single-Entry Factory Loops
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-700">
                <span className="px-2 py-0.5 rounded-md bg-white border border-orange-200">Mobile Order</span>
                <ArrowRight className="w-3 h-3 text-brand-500" />
                <span className="px-2 py-0.5 rounded-md bg-white border border-orange-200">GST & FEFO</span>
                <ArrowRight className="w-3 h-3 text-brand-500" />
                <span className="px-2 py-0.5 rounded-md bg-white border border-orange-200">BOM & Cost/Pkt</span>
                <ArrowRight className="w-3 h-3 text-brand-500" />
                <span className="px-2 py-0.5 rounded-md bg-white border border-orange-200">Auditor Exports</span>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Username</label>
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-medium"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Password</label>
                <div className="relative">
                  <input
                    type={showPw ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 pr-10 text-sm font-medium"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label="Toggle password visibility"
                  >
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs px-3.5 py-2.5 font-medium">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-gradient-to-r from-brand-600 to-brand-700 hover:from-brand-700 hover:to-brand-900 text-white font-bold py-3 rounded-xl text-sm shadow-md transition disabled:opacity-60 flex items-center justify-center gap-2"
              >
                <Lock className="w-4 h-4" />
                {loading ? "Signing in..." : "Sign In"}
              </button>
            </form>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-500">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              Role-isolated JWT auth
            </span>
            <span>
              Demo pass: <code className="bg-slate-100 px-1.5 py-0.5 rounded font-mono text-slate-800">demo123</code>
            </span>
          </div>
        </div>

        {/* Right: Quick Role Launchers */}
        <div className="lg:col-span-7 bg-white/95 backdrop-blur rounded-3xl shadow-2xl p-6 sm:p-8 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-sm font-extrabold text-slate-900 uppercase tracking-wider">
                1-Click Role Launchers
              </h2>
              <span className="text-[11px] font-semibold text-slate-500">6 Seeded Accounts • RBAC Active</span>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              Select a persona below to walk through the Section 5 benchmark or inspect role-scoped views:
            </p>

            <div className="grid sm:grid-cols-2 gap-3">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.username}
                  onClick={() => doLogin(acc.username, "demo123")}
                  disabled={loading}
                  className="flex flex-col justify-between p-4 rounded-2xl border border-slate-200 hover:border-brand-400 hover:bg-orange-50/40 hover:shadow-md text-left transition group bg-white"
                >
                  <div className="flex items-start justify-between gap-2 w-full mb-2.5">
                    <div className="w-9 h-9 rounded-xl bg-slate-100 group-hover:bg-white flex items-center justify-center border border-slate-200 shadow-xs">
                      {acc.icon}
                    </div>
                    <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${acc.accent}`}>
                      {acc.badge}
                    </span>
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-900 group-hover:text-brand-700 flex items-center justify-between">
                      {acc.title}
                      <ArrowRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity text-brand-600" />
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 leading-relaxed">{acc.subtitle}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>Factory GSTIN: <b className="font-mono text-slate-700">33AABCK1234F1Z5</b></span>
            <span>Master Benchmark: <b>Murukku 200 g (200 pkts/batch)</b></span>
          </div>
        </div>
      </div>
    </div>
  );
}
