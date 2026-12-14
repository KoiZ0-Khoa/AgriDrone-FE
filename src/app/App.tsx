import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { App as AntApp, ConfigProvider } from 'antd'
import viVN from 'antd/locale/vi_VN'
import { lazy, Suspense, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { alertComponentTheme } from '../components/alertTheme'
import { AuthProvider } from '../features/auth/AuthContext'
import { ProtectedRoute } from '../features/auth/ProtectedRoute'
import { SystemAdminRoute, SystemManagerRoute, TenantRoute } from '../features/auth/RoleRoutes'
import { SectionTabs } from '../layouts/navigation'
import { managerOpsTabs, plantAiBase, plantAiTabs, surveyOrderTabs } from '../layouts/systemAdminNav'

const HomePage = lazy(() =>
  import('../features/home/HomePage').then((module) => ({ default: module.HomePage })),
)
const LoginPage = lazy(() =>
  import('../features/auth/LoginPage').then((module) => ({ default: module.LoginPage })),
)
const ForgotPasswordPage = lazy(() =>
  import('../features/auth/AuthActionPages').then((module) => ({ default: module.ForgotPasswordPage })),
)
const ResetPasswordPage = lazy(() =>
  import('../features/auth/AuthActionPages').then((module) => ({ default: module.ResetPasswordPage })),
)
const AppLayout = lazy(() =>
  import('../layouts/AppLayout').then((module) => ({ default: module.AppLayout })),
)
const SystemAdminLayout = lazy(() =>
  import('../layouts/SystemAdminLayout').then((module) => ({ default: module.SystemAdminLayout })),
)
const DashboardPage = lazy(() =>
  import('../pages/DashboardPage').then((module) => ({ default: module.DashboardPage })),
)
const FarmsPage = lazy(() =>
  import('../features/farms/FarmsPage').then((module) => ({ default: module.FarmsPage })),
)
const FarmDetailPage = lazy(() =>
  import('../features/farms/FarmsPage').then((module) => ({ default: module.FarmDetailPage })),
)
const ArchivedFarmsPage = lazy(() => import('../features/farms/ArchivedFarmsPage').then(m => ({ default: m.ArchivedFarmsPage })))
const ArchivedFarmDetailPage = lazy(() => import('../features/farms/ArchivedFarmsPage').then(m => ({ default: m.ArchivedFarmDetailPage })))
const ZonesPage = lazy(() =>
  import('../features/farms/ZonesPage').then((module) => ({ default: module.ZonesPage })),
)
const NotFoundPage = lazy(() =>
  import('../pages/NotFoundPage').then((module) => ({ default: module.NotFoundPage })),
)
const AccountPage = lazy(() => import('../management/AccountPage').then(m => ({ default: m.AccountPage })))
const TeamPage = lazy(() => import('../management/TeamPage').then(m => ({ default: m.TeamPage })))
const MyFarmsPage = lazy(() => import('../management/MyFarmsPage').then(m => ({ default: m.MyFarmsPage })))
const SystemPage = lazy(() => import('../management/SystemPage').then(m => ({ default: m.SystemPage })))
const SystemDashboardPage = lazy(() => import('../management/SystemDashboardPage').then(m => ({ default: m.SystemDashboardPage })))
const InvitationPage = lazy(() => import('../management/InvitationPage').then(m => ({ default: m.InvitationPage })))
const OwnerSurveyResultPage = lazy(() => import('../features/surveys/OwnerSurveyResultPage').then(m => ({ default: m.OwnerSurveyResultPage })))
const OwnerPaymentsPage = lazy(() => import('../features/surveys/OwnerPaymentsPage').then(m => ({ default: m.OwnerPaymentsPage })))
const ManagerBaseMapsPage = lazy(() => import('../features/surveys/ManagerBaseMapsPage').then(m => ({ default: m.ManagerBaseMapsPage })))
const FarmBaseMapsPage = lazy(() => import('../features/baseMaps/FarmBaseMapsPage').then(m => ({ default: m.FarmBaseMapsPage })))
const ManagersPage = lazy(() => import('../features/surveys/ManagersPage').then(m => ({ default: m.ManagersPage })))
const AdminManagerSchedulePage = lazy(() => import('../features/surveys/AdminManagerSchedulePage').then(m => ({ default: m.AdminManagerSchedulePage })))
const ManagerDeadlinePolicyPage = lazy(() => import('../features/surveys/ManagerDeadlinePolicyPage').then(m => ({ default: m.ManagerDeadlinePolicyPage })))
const FieldCheckinPolicyPage = lazy(() => import('../features/surveys/FieldCheckinPolicyPage').then(m => ({ default: m.FieldCheckinPolicyPage })))
const ManagerSchedulePage = lazy(() => import('../features/surveys/ManagerSchedulePage').then(m => ({ default: m.ManagerSchedulePage })))
const ServicesPage = lazy(() => import('../features/surveys/ServicesPage').then(m => ({ default: m.ServicesPage })))
const PricingConfigPage = lazy(() => import('../features/surveys/PricingConfigPage').then(m => ({ default: m.PricingConfigPage })))
const RequestsPage = lazy(() => import('../features/surveys/RequestsPage').then(m => ({ default: m.RequestsPage })))
const RequestDetailPage = lazy(() => import('../features/surveys/RequestsPage').then(m => ({ default: m.RequestDetailPage })))
const SystemOrdersPage = lazy(() => import('../features/surveys/SystemOrdersPage').then(m => ({ default: m.SystemOrdersPage })))
const SystemOrderDetailPage = lazy(() => import('../features/surveys/SystemOrderDetailPage').then(m => ({ default: m.SystemOrderDetailPage })))
const AdminQualityRefundPage = lazy(() => import('../features/surveys/AdminQualityRefundPage').then(m => ({ default: m.AdminQualityRefundPage })))
const RevenueDashboardPage = lazy(() => import('../features/reports/RevenueDashboardPage').then(m => ({ default: m.RevenueDashboardPage })))
const SurveyIntakePage = lazy(() => import('../features/surveys/SurveyIntakePage').then(m => ({ default: m.SurveyIntakePage })))
const SystemManagerLayout = lazy(() => import('../layouts/SystemManagerLayout').then(m => ({ default: m.SystemManagerLayout })))
const ManagerFarmsPage = lazy(() => import('../features/surveys/ManagerFarmsPage').then(m => ({ default: m.ManagerFarmsPage })))
const ManagerFarmDetailPage = lazy(() => import('../features/surveys/ManagerFarmDetailPage').then(m => ({ default: m.ManagerFarmDetailPage })))
const ManagerOrdersPage = lazy(() => import('../features/surveys/ManagerOrdersPage').then(m => ({ default: m.ManagerOrdersPage })))
const ManagerOrderDetailPage = lazy(() => import('../features/surveys/ManagerOrdersPage').then(m => ({ default: m.ManagerOrderDetailPage })))
const PlantHealthPage = lazy(() => import('../features/surveys/PlantHealthPage').then(m => ({ default: m.PlantHealthPage })))
const ComboInferencePolicyPage = lazy(() => import('../features/surveys/ComboInferencePolicyPage').then(m => ({ default: m.ComboInferencePolicyPage })))
const ManagerHealthReviewPage = lazy(() => import('../features/surveys/ManagerHealthReviewPage').then(m => ({ default: m.ManagerHealthReviewPage })))
const ManagerResultReviewPage = lazy(() => import('../features/surveys/ManagerResultReviewPage').then(m => ({ default: m.ManagerResultReviewPage })))
const ManagerPlantHealthMapPage = lazy(() => import('../features/surveys/ManagerPlantHealthMapPage').then(m => ({ default: m.ManagerPlantHealthMapPage })))
const ManagerMissionDetailPage = lazy(() => import('../features/missions/ManagerMissionDetailPage').then(m => ({ default: m.ManagerMissionDetailPage })))
const DronesPage = lazy(() => import('../features/drones/DronesPage').then(m => ({ default: m.DronesPage })))
const PreflightChecklistPage = lazy(() => import('../features/missions/PreflightChecklistPage').then(m => ({ default: m.PreflightChecklistPage })))

export function App() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: 1, staleTime: 30_000, refetchOnWindowFocus: false },
          mutations: { retry: false },
        },
      }),
  )

  return (
    <ConfigProvider
      locale={viVN}
      theme={{
        token: {
          colorPrimary: '#0c8c5e',
          colorInfo: '#0c8c5e',
          colorSuccess: '#0c8c5e',
          colorWarning: '#8a5a00',
          colorError: '#b42318',
          colorText: '#000000',
          colorTextSecondary: '#60646c',
          colorBorder: '#dddddd',
          borderRadius: 4,
          fontFamily: "'Inter Variable', Inter, ui-sans-serif, system-ui, sans-serif",
        },
        components: {
          Alert: alertComponentTheme,
          Button: { controlHeight: 42, fontWeight: 500, borderRadius: 4 },
          Input: { controlHeight: 46, borderRadius: 4 },
        },
      }}
    >
      <AntApp>
        <QueryClientProvider client={queryClient}>
          <BrowserRouter>
            <AuthProvider>
              <Suspense fallback={<div className="route-loading">Đang tải giao diện…</div>}>
                <Routes>
                  <Route path="/" element={<HomePage />} />
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/register" element={<Navigate to="/request-survey" replace />} />
                  <Route path="/request-survey" element={<SurveyIntakePage />} />
                  <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                  <Route path="/reset-password" element={<ResetPasswordPage />} />
                  <Route path="/invitation" element={<InvitationPage />} />
                  <Route path="/accept-invitation" element={<InvitationPage />} />
                  <Route path="/accept-system-manager-invitation" element={<InvitationPage kind="system-manager" />} />
                  <Route element={<ProtectedRoute />}>
                    <Route element={<TenantRoute />}>
                      <Route element={<AppLayout />}>
                        <Route path="/dashboard" element={<DashboardPage />} />
                        <Route path="/farms" element={<FarmsPage />} />
                        <Route path="/farms/archived" element={<ArchivedFarmsPage />} />
                        <Route path="/farms/archived/:farmId" element={<ArchivedFarmDetailPage />} />
                        <Route path="/farms/:farmId" element={<FarmDetailPage />} />
                        <Route path="/zones" element={<ZonesPage />} />
                        <Route path="/farms/:farmId/base-maps" element={<FarmBaseMapsPage />} />
                        <Route path="/farms/:farmId/base-maps/:versionId" element={<FarmBaseMapsPage />} />
                        <Route path="/account" element={<AccountPage />} />
                        <Route path="/team" element={<TeamPage />} />
                        <Route path="/my-farms" element={<MyFarmsPage />} />
                        <Route path="/survey-requests/new" element={<SurveyIntakePage owner />} />
                        <Route path="/survey-payments" element={<OwnerPaymentsPage />} />
                        <Route path="/survey-payments/return" element={<OwnerPaymentsPage />} />
                        <Route path="/survey-payments/:orderId" element={<OwnerPaymentsPage />} />
                        <Route path="/survey-payments/:orderId/result" element={<OwnerSurveyResultPage />} />
                      </Route>
                    </Route>
                    <Route element={<SystemAdminRoute />}>
                      <Route element={<SystemAdminLayout />}>
                        <Route path="/system" element={<SystemDashboardPage />} />
                        <Route path="/system/tenants" element={<SystemPage section="tenants" />} />
                        <Route path="/system/users" element={<SystemPage section="users" />} />
                        <Route element={<SectionTabs tabs={plantAiTabs} ariaLabel="Chẩn đoán cây trồng" />}>
                          <Route path={plantAiTabs[0].to} element={<SystemPage section="plant-conditions" />} />
                          <Route path={plantAiTabs[1].to} element={<PlantHealthPage />} />
                          <Route path={plantAiTabs[2].to} element={<ComboInferencePolicyPage />} />
                        </Route>
                        <Route path={plantAiBase} element={<Navigate to={plantAiTabs[0].to} replace />} />
                        <Route path="/system/plant-conditions" element={<Navigate to={plantAiTabs[0].to} replace />} />
                        <Route path="/system/plant-health" element={<Navigate to={plantAiTabs[1].to} replace />} />
                        <Route path="/system/combo-inference-policy" element={<Navigate to={plantAiTabs[2].to} replace />} />
                        <Route path="/system/account" element={<AccountPage />} />
                        <Route element={<SectionTabs tabs={managerOpsTabs} ariaLabel="Quản lý System Manager" />}>
                          <Route path="/system/managers" element={<ManagersPage />} />
                          <Route path="/system/managers/schedule" element={<AdminManagerSchedulePage />} />
                          <Route path="/system/managers/deadline-policies" element={<ManagerDeadlinePolicyPage />} />
                          <Route path="/system/managers/field-checkin-policies" element={<FieldCheckinPolicyPage />} />
                        </Route>
                        <Route path="/system/drones" element={<DronesPage />} />
                        <Route path="/system/preflight-checklist" element={<PreflightChecklistPage />} />
                        <Route path="/system/survey-services" element={<ServicesPage />} />
                        <Route path="/system/pricing-config" element={<PricingConfigPage />} />
                        <Route path="/system/survey-requests" element={<RequestsPage />} />
                        <Route path="/system/survey-requests/:requestId" element={<RequestDetailPage />} />
                        <Route element={<SectionTabs tabs={surveyOrderTabs} ariaLabel="Đơn khảo sát" />}>
                          <Route path="/system/survey-orders" element={<SystemOrdersPage />} />
                          <Route path="/system/survey-orders/:orderId" element={<SystemOrderDetailPage />} />
                          <Route path="/system/survey-orders/quality-refunds" element={<AdminQualityRefundPage />} />
                          <Route path="/system/survey-orders/quality-refunds/:orderId" element={<AdminQualityRefundPage />} />
                        </Route>
                        <Route path="/system/revenue" element={<RevenueDashboardPage />} />
                        <Route path="/system/survey-orders/:orderId/authorizations" element={<Navigate to="/system/survey-orders" replace />} />
                      </Route>
                    </Route>
                    <Route element={<SystemManagerRoute />}>
                      <Route element={<SystemManagerLayout />}>
                        <Route path="/manager" element={<ManagerFarmsPage />} />
                        <Route path="/manager/farms/:farmId" element={<ManagerFarmDetailPage />} />
                        <Route path="/manager/farms/:farmId/base-maps" element={<FarmBaseMapsPage />} />
                        <Route path="/manager/farms/:farmId/base-maps/:versionId" element={<FarmBaseMapsPage />} />
                        <Route path="/manager/farms/:farmId/base-map-drafts" element={<ManagerBaseMapsPage />} />
                        <Route path="/manager/farms/:farmId/base-map-drafts/:draftId" element={<ManagerBaseMapsPage />} />
                        <Route path="/manager/farms/:farmId/plant-health" element={<ManagerPlantHealthMapPage />} />
                        <Route path="/manager/orders" element={<ManagerOrdersPage />} />
                        <Route path="/manager/orders/:orderId" element={<ManagerOrderDetailPage />} />
                        <Route path="/manager/schedule" element={<ManagerSchedulePage />} />
                        <Route path="/manager/orders/:orderId/health-review" element={<ManagerHealthReviewPage />} />
                        <Route path="/manager/orders/:orderId/result-review" element={<ManagerResultReviewPage />} />
                        <Route path="/manager/farms/:farmId/missions/:missionId" element={<ManagerMissionDetailPage />} />
                        <Route path="/manager/account" element={<AccountPage />} />
                      </Route>
                    </Route>
                  </Route>
                  <Route path="*" element={<NotFoundPage />} />
                </Routes>
              </Suspense>
            </AuthProvider>
          </BrowserRouter>
        </QueryClientProvider>
      </AntApp>
    </ConfigProvider>
  )
}
