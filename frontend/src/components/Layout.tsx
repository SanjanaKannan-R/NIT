import React from "react";
import { LogOut, Wifi, WifiOff } from "lucide-react";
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
  salesman: { label: "Field Salesman", color: "bg-sky-100 text-sky-800" },
  admin: { label: "Factory Admin", color: "bg-brand-100 text-brand-900" },
  production: { label: "Production Floor", color: "bg-amber-100 text-amber-900" },
  accountant: { label: "Auditor (Read-Only)", color: "bg-purple-100 text-purple-900" },
  owner: { label: "Owner Executive", color: "bg-emerald-100 text-emerald-900" },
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
  const roleBadge = ROLE_LABELS[user.role] || { label: user.role, color: "bg-slate-100 text-slate-800" };
  const isSalesman = user.role === "salesman";

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 py-2.5 flex items-center justify-between shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-brand-600 text-white font-bold flex items-center justify-center text-sm">
            KS
          </div>
          <div>
            <div className="font-bold text-slate-900 text-sm sm:text-base leading-tight">
              Kaveri Traditional Snacks
            </div>
            <div className="text-[11px] text-slate-500">Order-to-Audit ERP • Tamil Nadu (GSTIN 33AABCK1234F1Z5)</div>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          {isSalesman && onToggleOffline && (
            <button
              onClick={onToggleOffline}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition ${
                offlineSimulated
                  ? "bg-red-50 text-red-700 border-red-300"
                  : "bg-emerald-50 text-emerald-700 border-emerald-200"
              }`}
              title="Toggle offline network simulation for field demo"
            >
              {offlineSimulated ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{offlineSimulated ? "Offline Mode" : "Online"}</span>
              {pendingSyncCount > 0 && (
                <span className="ml-1 px-1.5 py-0.2 bg-amber-500 text-white rounded-full text-[10px]">
                  {pendingSyncCount} queued
                </span>
              )}
            </button>
          )}

          <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${roleBadge.color}`}>
            {roleBadge.label}
          </span>
          <span className="hidden md:inline text-xs text-slate-600 font-medium">{user.full_name}</span>
          <button
            onClick={onLogout}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 border border-slate-200"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Switch Role</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex flex-col md:flex-row">
        {/* Desktop Sidebar */}
        {!isSalesman && (
          <aside className="hidden md:flex md:w-56 flex-col bg-white border-r border-slate-200 p-3 gap-1">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onSelectTab(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium text-left transition ${
                    active
                      ? "bg-brand-50 text-brand-700 border border-brand-200"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </aside>
        )}

        {/* Mobile / Tablet Top Scroll Nav (for non-salesman roles on small screens) */}
        {!isSalesman && (
          <nav className="md:hidden flex overflow-x-auto bg-white border-b border-slate-200 px-2 py-1.5 gap-1">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onSelectTab(item.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                    active ? "bg-brand-600 text-white" : "text-slate-600 bg-slate-100"
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        )}

        <main className={`flex-1 p-3 sm:p-6 max-w-7xl w-full mx-auto ${isSalesman ? "pb-24" : ""}`}>
          {children}
        </main>
      </div>

      {/* Mobile Bottom Nav for Salesman */}
      {isSalesman && (
        <nav className="fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 flex justify-around py-1.5 shadow-lg">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectTab(item.id)}
                className={`flex flex-col items-center gap-0.5 px-4 py-1 rounded-lg text-xs font-medium ${
                  active ? "text-brand-600" : "text-slate-500"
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
