import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './features/auth/AuthContext';
import { LoginPage } from './features/auth/LoginPage';
import { ForgotPasswordPage } from './features/auth/ForgotPasswordPage';
import { ResetPasswordPage } from './features/auth/ResetPasswordPage';
import { RequireAuth } from './features/auth/RequireAuth';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { ProfilePage } from './features/dashboard/ProfilePage';
import { WorkspaceRoute } from './features/workspaces/WorkspaceRoute';
import { StorePage } from './features/store/StorePage';
import { CatalogPage } from './features/store/CatalogPage';
import { ProductFormPage } from './features/store/ProductFormPage';
import { ProductDetailPage } from './features/store/ProductDetailPage';
import { StockEntryPage } from './features/store/StockEntryPage';
import { CategoriesPage } from './features/store/CategoriesPage';
import { HistoryPage } from './features/store/HistoryPage';
import { PosPage } from './features/store/PosPage';
import { CashPage } from './features/store/CashPage';
import { SalesHistoryPage } from './features/store/SalesHistoryPage';
import { CustomersPage } from './features/store/CustomersPage';
import { DebtsPage } from './features/store/DebtsPage';
import { ReturnsPage } from './features/store/ReturnsPage';
import { PosTilesPage } from './features/store/PosTilesPage';
import { AgendaPage } from './features/store/AgendaPage';
import { SuppliersPage } from './features/store/SuppliersPage';
import { PurchasesPage } from './features/store/PurchasesPage';
import { SupplierDetailPage } from './features/store/SupplierDetailPage';
import { SupplierDebtsPage } from './features/store/SupplierDebtsPage';
import { SupplierOrdersPage } from './features/store/SupplierOrdersPage';
import { AccountingPage } from './features/store/AccountingPage';
import { StatisticsPage } from './features/store/StatisticsPage';
import { PendingFeaturePage } from './features/store/PendingFeaturePage';
import { FinanceHomePage } from './features/finance/FinanceHomePage';
import { FinanceAccountsPage } from './features/finance/FinanceAccountsPage';
import { FinanceMovementsPage } from './features/finance/FinanceMovementsPage';
import { FinanceBudgetsPage } from './features/finance/FinanceBudgetsPage';
import { FinanceGoalsPage } from './features/finance/FinanceGoalsPage';
import { FinanceObligationsPage } from './features/finance/FinanceObligationsPage';
import { FinanceCategoriesPage } from './features/finance/FinanceCategoriesPage';
import { FinanceTransfersPage } from './features/finance/FinanceTransfersPage';
import { FinanceSimulationsPage } from './features/finance/FinanceSimulationsPage';
import { BackupPage } from './features/finance/BackupPage';
import { DiagnosticsPage } from './features/finance/DiagnosticsPage';
import { AdminUsersPage } from './features/store/AdminUsersPage';
import { InventoryToolsPage } from './features/store/InventoryToolsPage';

export default function App() {
  useEffect(() => {
    const preventNumberWheel = (event: WheelEvent) => {
      if (event.target instanceof HTMLInputElement && event.target.type === 'number' && document.activeElement === event.target) {
        event.target.blur();
      }
    };
    document.addEventListener('wheel', preventNumberWheel, { passive: true });
    return () => document.removeEventListener('wheel', preventNumberWheel);
  }, []);

  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/recuperar" element={<ForgotPasswordPage />} />
          <Route path="/restablecer" element={<ResetPasswordPage />} />

          <Route element={<RequireAuth />}>
            <Route path="/app" element={<DashboardPage />} />
            <Route path="/app/perfil" element={<ProfilePage />} />

            <Route path="/app/tienda" element={<WorkspaceRoute type="store" />}>
              <Route index element={<StorePage />} />
              <Route path="venta" element={<PosPage />} />
              <Route path="ventas" element={<SalesHistoryPage />} />
              <Route path="caja" element={<CashPage key="cash-summary" />} />
              <Route path="caja/movimientos" element={<CashPage key="cash-movements" movementsOnly initialOperation="movement" />} />
              <Route path="caja/transferencias" element={<CashPage key="cash-transfers" movementsOnly initialOperation="movement" initialMovementKind="transfer" />} />
              <Route path="caja/arqueo" element={<CashPage key="cash-close" initialOperation="close" />} />
              <Route path="caja/historial" element={<CashPage key="cash-history" movementsOnly />} />
              <Route path="clientes" element={<CustomersPage />} />
              <Route path="fiado" element={<DebtsPage />} />
              <Route path="devoluciones" element={<ReturnsPage />} />
              <Route path="agenda" element={<AgendaPage />} />
              <Route path="proveedores" element={<SuppliersPage />} />
              <Route path="proveedores/:supplierId" element={<SupplierDetailPage />} />
              <Route path="compras" element={<PurchasesPage />} />
              <Route path="cuentas-por-pagar" element={<SupplierDebtsPage />} />
              <Route path="pedidos" element={<SupplierOrdersPage />} />
              <Route path="contabilidad" element={<AccountingPage />} />
              <Route path="estadisticas" element={<StatisticsPage />} />
              <Route path="pos/tarjetas" element={<PosTilesPage />} />
              <Route path="pendiente/:feature" element={<PendingFeaturePage />} />
              <Route path="catalogo" element={<CatalogPage />} />
              <Route path="catalogo/nuevo" element={<ProductFormPage />} />
              <Route path="catalogo/:id" element={<ProductDetailPage />} />
              <Route path="catalogo/:id/editar" element={<ProductFormPage />} />
              <Route path="catalogo/herramientas" element={<InventoryToolsPage />} />
              <Route path="existencias" element={<StockEntryPage />} />
              <Route path="categorias" element={<CategoriesPage />} />
              <Route path="historial" element={<HistoryPage />} />
              <Route path="respaldos" element={<BackupPage key="store-backups" />} />
              <Route path="diagnostico" element={<DiagnosticsPage key="store-diagnostics" />} />
              <Route path="administracion" element={<AdminUsersPage />} />
            </Route>
            <Route path="/app/familia" element={<WorkspaceRoute type="family" />}>
              <Route index element={<FinanceHomePage key="family-home" />} />
              <Route path="cuentas" element={<FinanceAccountsPage key="family-accounts" />} />
              <Route path="movimientos" element={<FinanceMovementsPage key="family-movements" />} />
              <Route path="presupuestos" element={<FinanceBudgetsPage key="family-budgets" />} />
              <Route path="metas" element={<FinanceGoalsPage key="family-goals" />} />
              <Route path="obligaciones" element={<FinanceObligationsPage key="family-obligations" />} />
              <Route path="categorias" element={<FinanceCategoriesPage key="family-categories" />} />
              <Route path="transferencias" element={<FinanceTransfersPage key="family-transfers" />} />
              <Route path="simulaciones" element={<FinanceSimulationsPage key="family-simulations" />} />
              <Route path="respaldos" element={<BackupPage key="family-backups" />} />
              <Route path="diagnostico" element={<DiagnosticsPage key="family-diagnostics" />} />
            </Route>
            <Route path="/app/personal" element={<WorkspaceRoute type="personal" />}>
              <Route index element={<FinanceHomePage key="personal-home" />} />
              <Route path="cuentas" element={<FinanceAccountsPage key="personal-accounts" />} />
              <Route path="movimientos" element={<FinanceMovementsPage key="personal-movements" />} />
              <Route path="presupuestos" element={<FinanceBudgetsPage key="personal-budgets" />} />
              <Route path="metas" element={<FinanceGoalsPage key="personal-goals" />} />
              <Route path="obligaciones" element={<FinanceObligationsPage key="personal-obligations" />} />
              <Route path="categorias" element={<FinanceCategoriesPage key="personal-categories" />} />
              <Route path="transferencias" element={<FinanceTransfersPage key="personal-transfers" />} />
              <Route path="simulaciones" element={<FinanceSimulationsPage key="personal-simulations" />} />
              <Route path="respaldos" element={<BackupPage key="personal-backups" />} />
              <Route path="diagnostico" element={<DiagnosticsPage key="personal-diagnostics" />} />
            </Route>

            <Route path="*" element={<Navigate to="/app" replace />} />
          </Route>

          <Route path="*" element={<Navigate to="/app" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
