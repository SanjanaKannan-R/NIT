import React from "react";
import { LogOut, ShieldCheck, Wifi, WifiOff } from "lucide-react";
import { User } from "../types";

export interface NavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
}

interface Props {
  user: User;
  navItems: NavItem[];
  activeTab: string;
  onSelectTab: (id: string) => void;
  onLogout: () => void;
  offlineSimulated?: boolean;
  onToggleOffline?: () => void;
  pendingSyncCount?: number;
  children: React.ReactNode;
}

const ROLE_LABELS: Record<string, { label: string; color: string }> = {
  salesman: { label: "Field Salesman", color: "bg-sky-50 text-sky-800 border-sky-200" },
  admin: { label: "Factory Admin", color: "bg-orange-50 text-brand-700 border-orange-200" },
  production: { label: "Production Floor", color: "bg-amber-50 text-amber-900 border-amber-200" },
  accountant: { label: "Auditor (Read-Only)", color: "bg-violet-50 text-violet-800 border-violet-200" },
  owner: { label: "Owner Executive", color: "bg-emerald-50 text-emerald-800 border-emerald-200" },
};

export function Layout({
  user,
  navItems,
  activeTab,
  onSelectTab,
  onLogout,
  offlineSimulated,
  onToggleOffline,
  pendingSyncCount = 0,
  children,
}: Props) {
  const roleBadge = ROLE_LABELS[user.role] || {
    label: user.role,
    color: "bg-slate-100 text-slate-800 border-slate-200",
  };
  const isSalesman = user.role === "salesman";

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200/90 px-4 sm:px-6 py-2.5 flex items-center justify-between shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white font-extrabold flex items-center justify-center text-sm shadow-sm">
            KS
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-900 text-sm sm:text-base tracking-tight leading-tight">
                Kaveri Traditional Snacks
              </span>
              <span className="hidden lg:inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                <ShieldCheck className="w-3 h-3 text-emerald-600" />
                FY 2026-27
              </span>
            </div>
            <div className="text-[11px] text-slate-500">
              Order-to-Audit ERP • Tamil Nadu (33) • <span className="font-mono">33AABCK1234F1Z5</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          {isSalesman && onToggleOffline && (
            <button
              onClick={onToggleOffline}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                offlineSimulated
                  ? "bg-rose-50 text-rose-700 border-rose-300 shadow-sm"
                  : "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
              }`}
              title="Toggle weak/offline network simulation for field demo"
            >
              {offlineSimulated ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
              <span>{offlineSimulated ? "Offline Mode" : "Online"}</span>
              {pendingSyncCount > 0 && (
                <span className="ml-0.5 px-1.5 py-0.2 bg-amber-500 text-white rounded-full text-[10px] font-bold">
                  {pendingSyncCount} queued
                </span>
              )}
            </button>
          )}

          <span className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${roleBadge.color}`}>
            {roleBadge.label}
          </span>
          <span className="hidden md:inline text-xs text-slate-600 font-medium">{user.full_name}</span>
          <button
            onClick={onLogout}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-100 border border-slate-200 bg-white transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Switch Role</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex flex-col md:flex-row">
        {!isSalesman && (
          <aside className="hidden md:flex md:w-60 flex-col bg-slate-900 text-slate-200 p-3.5 gap-1.5 shrink-0">
            <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Workspace
            </div>
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onSelectTab(item.id)}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-medium text-left transition ${
                    active
                      ? "bg-brand-600 text-white shadow-sm"
                      : "text-slate-300 hover:bg-slate-800 hover:text-white"
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
            <div className="mt-auto pt-4 border-t border-slate-800 px-3 py-2 text-[11px] text-slate-400 space-y-1">
              <div className="font-semibold text-slate-300">Single-Entry Traceability</div>
              <div>Ledger-derived stock • FIFO raw • FEFO dispatch • Integer-paisa GST</div>
            </div>
          </aside>
        )}

        {!isSalesman && (
          <nav className="md:hidden flex overflow-x-auto bg-white border-b border-slate-200 px-2.5 py-2 gap-1.5">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onSelectTab(item.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                    active ? "bg-brand-600 text-white shadow-sm" : "text-slate-600 bg-slate-100 hover:bg-slate-200"
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        )}

        <main className={`flex-1 p-3.5 sm:p-6 max-w-7xl w-full mx-auto ${isSalesman ? "pb-28" : ""}`}>
          {children}
        </main>
      </div>

      {isSalesman && (
        <nav className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 flex justify-around py-2 shadow-lg">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectTab(item.id)}
                className={`flex flex-col items-center gap-0.5 px-5 py-1 rounded-xl text-xs font-semibold transition ${
                  active ? "text-brand-600 bg-orange-50" : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}
