import { useEffect, useState } from "react";
import {
  BarChart3,
  ClipboardList,
  Database,
  Factory,
  FileSpreadsheet,
  Package,
  PlusCircle,
  Receipt,
  TrendingUp,
} from "lucide-react";
import { clearAuthSession, getStoredToken, getStoredUser } from "./api/client";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Layout, NavItem } from "./components/Layout";
import { loadOfflineQueue } from "./offline/queue";
import { AdminBillingPage } from "./pages/AdminBillingPage";
import { AdminOrdersPage } from "./pages/AdminOrdersPage";
import { InventoryPage } from "./pages/InventoryPage";
import { LoginPage } from "./pages/LoginPage";
import { MastersPage } from "./pages/MastersPage";
import { OwnerDashboardPage } from "./pages/OwnerDashboardPage";
import { ProductionPage } from "./pages/ProductionPage";
import { ReportsPage } from "./pages/ReportsPage";
import { SalesmanMobilePage } from "./pages/SalesmanMobilePage";
import { User, UserRole } from "./types";

function getNavForRole(role: UserRole): NavItem[] {
  if (role === "salesman") {
    return [
      { id: "new_order", label: "New Order", icon: <PlusCircle className="w-4 h-4" /> },
      { id: "my_orders", label: "My Orders", icon: <ClipboardList className="w-4 h-4" /> },
      { id: "customer_sales", label: "My Sales", icon: <BarChart3 className="w-4 h-4" /> },
    ];
  }
  if (role === "production") {
    return [
      { id: "production", label: "Production Floor", icon: <Factory className="w-4 h-4" /> },
      { id: "inventory", label: "Inventory & Ledger", icon: <Package className="w-4 h-4" /> },
    ];
  }
  if (role === "accountant") {
    return [
      { id: "reports", label: "Audit Reports", icon: <FileSpreadsheet className="w-4 h-4" /> },
      { id: "inventory", label: "Stock & Ledger", icon: <Package className="w-4 h-4" /> },
      { id: "billing", label: "Invoices (View)", icon: <Receipt className="w-4 h-4" /> },
    ];
  }
  if (role === "owner") {
    return [
      { id: "owner", label: "Owner Summary", icon: <TrendingUp className="w-4 h-4" /> },
      { id: "reports", label: "Reports & Exports", icon: <FileSpreadsheet className="w-4 h-4" /> },
      { id: "inventory", label: "Stock Levels", icon: <Package className="w-4 h-4" /> },
      { id: "production", label: "Production & Cost", icon: <Factory className="w-4 h-4" /> },
    ];
  }
  // admin
  return [
    { id: "orders", label: "Orders Queue", icon: <ClipboardList className="w-4 h-4" /> },
    { id: "billing", label: "Billing & Dispatch", icon: <Receipt className="w-4 h-4" /> },
    { id: "production", label: "Production & Cost", icon: <Factory className="w-4 h-4" /> },
    { id: "inventory", label: "Inventory & Ledger", icon: <Package className="w-4 h-4" /> },
    { id: "masters", label: "Masters & BOMs", icon: <Database className="w-4 h-4" /> },
    { id: "reports", label: "Monthly Reports", icon: <FileSpreadsheet className="w-4 h-4" /> },
    { id: "owner", label: "Owner Summary", icon: <TrendingUp className="w-4 h-4" /> },
  ];
}

export function App() {
  const [user, setUser] = useState<User | null>(() => {
    return getStoredToken() ? getStoredUser<User>() : null;
  });
  const [activeTab, setActiveTab] = useState<string>("");
  const [offlineSimulated, setOfflineSimulated] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);

  useEffect(() => {
    if (user) {
      const items = getNavForRole(user.role);
      setActiveTab(items[0].id);
      setPendingSyncCount(loadOfflineQueue(user.username).length);
    }
  }, [user]);

  if (!user) {
    return <LoginPage onLoginSuccess={setUser} />;
  }

  const navItems = getNavForRole(user.role);
  const currentTab = navItems.some((n) => n.id === activeTab) ? activeTab : navItems[0].id;

  function handleLogout() {
    clearAuthSession();
    setUser(null);
    setOfflineSimulated(false);
  }

  return (
    <Layout
      user={user}
      navItems={navItems}
      activeTab={currentTab}
      onSelectTab={setActiveTab}
      onLogout={handleLogout}
      offlineSimulated={offlineSimulated}
      onToggleOffline={() => setOfflineSimulated((v) => !v)}
      pendingSyncCount={pendingSyncCount}
    >
      <ErrorBoundary resetKey={`${user.username}:${currentTab}`}>
        {user.role === "salesman" && (
          <SalesmanMobilePage
            user={user}
            activeTab={currentTab}
            offlineSimulated={offlineSimulated}
            onQueueCountChange={setPendingSyncCount}
          />
        )}

        {user.role !== "salesman" && (
          <>
            {currentTab === "orders" && <AdminOrdersPage onNavigateTab={setActiveTab} />}
            {currentTab === "billing" && <AdminBillingPage role={user.role} />}
            {currentTab === "production" && <ProductionPage role={user.role} />}
            {currentTab === "inventory" && <InventoryPage role={user.role} />}
            {currentTab === "masters" && <MastersPage />}
            {currentTab === "reports" && <ReportsPage />}
            {currentTab === "owner" && <OwnerDashboardPage />}
          </>
        )}
      </ErrorBoundary>
    </Layout>
  );
}

export default App;
