import { Suspense, useCallback, useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { getBillFeature } from '../lib/accounts/billPayments.js';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n.jsx';
import { useBusinessSettings } from '../lib/business/businessSettings';
import Sidebar from '../components/layout/Sidebar';
import Topbar from '../components/layout/Topbar';
import MobileNav from '../components/layout/MobileNav';
import PullToRefresh from '../components/layout/PullToRefresh';
import Notice from '../components/ui/Notice';
import RouteFallback from '../components/layout/RouteFallback';
import SubscriptionStatusBanner, { formatSubscriptionStatusDate } from '../components/subscription/SubscriptionStatusBanner.jsx';
import { isOwnStaffMembership } from '../lib/accessControl';
import { hasUnverifiedEmail, isStaffActivationRequired } from '../lib/authFlow';
import { getSubscriptionGuard, getSubscriptionStatusState } from '../lib/subscription';
import { buildSettingsTabPath, ORDER_ATTRIBUTES_SETTINGS_TAB, SUBSCRIPTION_SETTINGS_TAB } from '../lib/business/settingsTabs';
import { broadcastStaleData, useSSE } from '../hooks/useSSE';
import { APP_REFRESH_EVENT } from '../lib/pwa';
import StudentsRoute from '../components/students/StudentsRoute.jsx';
import GoldLoansRoute from '../components/goldLoans/GoldLoansRoute.jsx';
import SellerStorageFailedNotice from '../components/onlineStore/storage/SellerStorageFailedNotice.jsx';
import { hasOnlineStoreAddon } from '../lib/onlineStore/access.js';
import {
  canUseHotelApis,
  canUseRestaurantApis,
} from '../lib/business/hospitality';
import {
  ActivationOnlyRoute,
  EmailActivationRequiredRoute,
  InvoiceAccessRoute,
  OWNER_AND_STAFF_ROLES,
  RoleGuard,
  ScopedRouteBoundary,
  SubscriptionFeatureRoute,
} from './guards';
import {
  ActivateAccount,
  Attendance,
  Banks,
  BankStatement,
  BillDetail,
  Budgets,
  CafeOrders,
  CashierBilling,
  Dashboard,
  FinancialStatements,
  GoldLoanDetail,
  GoldLoans,
  ItemPartyReport,
  PaymentRegister,
  PhoneScanner,
  HotelFrontDesk,
  HotelHousekeeping,
  HotelRooms,
  HotelStay,
  Inventory,
  Invoice,
  Kitchen,
  Parties,
  Profile,
  Purchases,
  QuickPos,
  Reports,
  RestaurantFloor,
  RestaurantOrder,
  Sales,
  Services,
  Settings,
  Staff,
  StaffSalaryProfile,
  StudentAttendance,
  StudentAttendanceHistory,
  StudentCourses,
  StudentDetail,
  StudentDues,
  StudentEnrollmentRedirect,
  StudentEnrollments,
  StudentShifts,
  Students,
  OnlineOrders,
  Tables,
  Tasks,
} from './pages';

// Accounts reports under Reports. Each page checks its own finer access
// (purchase prices for the statements) and explains when it is missing.
const ACCOUNTS_REPORT_PAGES = [
  { path: 'reports/trading-account', element: <FinancialStatements statement="trading" /> },
  { path: 'reports/profit-loss', element: <FinancialStatements statement="profit-loss" /> },
  { path: 'reports/balance-sheet', element: <FinancialStatements statement="balance-sheet" /> },
  { path: 'reports/item-party', element: <ItemPartyReport /> },
  { path: 'reports/bill-payments', element: <PaymentRegister /> },
];

// Gold loans add-on: GoldLoansRoute sends shops without it back to /app.
const GOLD_LOAN_ROUTES = [
  { path: 'gold-loans', Page: GoldLoans },
  { path: 'gold-loans/:loanId', Page: GoldLoanDetail },
];

const STUDENT_ROUTES = [
  { path: 'students', need: 'students', Page: Students },
  { path: 'students/attendance', need: 'attendance', Page: StudentAttendance },
  { path: 'students/attendance/history', need: 'attendance', Page: StudentAttendanceHistory },
  { path: 'students/dues', need: 'students', Page: StudentDues },
  { path: 'students/enrollments', need: 'students', Page: StudentEnrollments },
  { path: 'students/courses', need: 'students', Page: StudentCourses },
  { path: 'students/shifts', need: 'attendance', Page: StudentShifts },
  { path: 'students/enrollment/:enrollmentId', need: 'students', Page: StudentEnrollmentRedirect },
  { path: 'students/:studentId', need: 'students', Page: StudentDetail },
];

function StaffOrPersonalProfileRoute() {
  const { role, accessControl } = useAuth();
  if (role === 'staff' && accessControl?.membershipId) {
    return <StaffSalaryProfile />;
  }
  return <Profile />;
}

function OwnOrManagedStaffSalaryRoute() {
  const { membershipId } = useParams();
  const { accessControl, canViewFeature } = useAuth();
  if (isOwnStaffMembership(accessControl, membershipId) || canViewFeature('staff')) {
    return <StaffSalaryProfile />;
  }
  return (
    <SubscriptionFeatureRoute featureKey="staff">
      <StaffSalaryProfile />
    </SubscriptionFeatureRoute>
  );
}

// Live screens refresh themselves from server events and often hold an order
// or cart in progress, so they are never reloaded from under the user.
const LIVE_SCREEN_PREFIXES = ['/app/pos', '/app/billing', '/app/orders', '/app/kitchen', '/app/hotel', '/app/tables'];

function canReloadScreenSafely(pathname = '') {
  if (LIVE_SCREEN_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) return false;
  // Any open dialog or full-screen overlay may hold a form being filled in.
  if (document.querySelector('[role="dialog"], [aria-modal="true"], .fixed.inset-0')) return false;
  const active = document.activeElement;
  if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT' || active.isContentEditable)) {
    return false;
  }
  return true;
}

// A bill's own page opens for whoever may open that kind of bill.
function BillDetailRoute() {
  const { type } = useParams();
  return (
    <SubscriptionFeatureRoute featureKey={getBillFeature(type)}>
      <BillDetail />
    </SubscriptionFeatureRoute>
  );
}

function LedgerRedirect() {
  const [searchParams] = useSearchParams();
  const partyId = searchParams.get('partyId');
  const target = partyId ? `/app/reports?tab=party&partyId=${partyId}` : `/app/reports?tab=party`;
  return <Navigate to={target} replace />;
}

export default function AppShell() {
  const { businessId, role, user, subscription, subscriptionAccess } = useAuth();
  useSSE();
  const { locale, t } = useI18n();
  const { businessProfile } = useBusinessSettings();
  const location = useLocation();
  const showVerificationBanner = hasUnverifiedEmail(user);
  const requiresActivation = isStaffActivationRequired(user, role);
  const servicesEnabled = businessProfile?.modules?.services !== false;
  const restaurantAddonEnabled = canUseRestaurantApis(businessProfile);
  const hotelEnabled = canUseHotelApis(businessProfile);
  const onlineStoreEnabled = hasOnlineStoreAddon(businessProfile);
  const cafeOrdersEnabled = businessProfile?.modules?.orders === true || businessProfile?.type === 'cafe' || businessProfile?.settings?.enabledModules?.includes('tables');
  const salesRoute = businessProfile?.salesFlow?.route || '/app/pos';
  const posPageElement = <QuickPos />;
  const ordersPageElement = restaurantAddonEnabled
    ? <RestaurantFloor />
    : cafeOrdersEnabled
      ? <CafeOrders />
      : <Navigate to={salesRoute} replace />;
  const subscriptionGuard = getSubscriptionGuard(subscription);
  const subscriptionStatusState = getSubscriptionStatusState(subscription);
  const hasRecoverableBusinessMismatch = role === 'owner' && subscriptionAccess?.guard === 'business_missing';
  const cancelAtPeriodEndActive = Boolean(
    (subscriptionAccess?.cancelAtPeriodEnd || subscription?.cancellation?.cancelAtPeriodEnd)
    && subscriptionAccess?.canUseApplication !== false
    && !subscriptionStatusState.isExpired
  );
  const cancelEffectiveUntilLabel = formatSubscriptionStatusDate(
    subscription?.cancellation?.effectiveUntil
      || subscription?.currentPlan?.subscriptionEndDate
      || subscription?.currentPlan?.nextBillingDate,
    locale
  );
  const subscriptionNotice = subscriptionStatusState.isExpired
    ? null
    : hasRecoverableBusinessMismatch
    ? null
    : subscriptionAccess?.canUseApplication === false
    ? {
      title: subscriptionGuard.title || t('appAccess.lockedTitle'),
      description: subscriptionGuard.description || t('appAccess.lockedDescription'),
      tone: 'warn',
    }
    : cancelAtPeriodEndActive
      ? {
        title: t('appAccess.cancelAtPeriodEndTitle'),
        description: t('appAccess.cancelAtPeriodEndDescription', { date: cancelEffectiveUntilLabel }),
        tone: 'warn',
        ctaLabel: subscriptionAccess?.canReactivate || subscription?.cancellation?.canReactivate
          ? t('appAccess.reactivateCta')
          : t('appAccess.manageSubscriptionCta'),
      }
    : (subscriptionAccess?.requiresPaymentSetup && !subscriptionStatusState.isTrialActive)
      ? {
        title: t('appAccess.paymentSetupTitle'),
        description: subscriptionGuard.description || t('appAccess.paymentSetupDescription'),
        tone: 'warn',
      }
      : subscriptionAccess?.requiresManualReview
        ? {
          title: t('appAccess.manualReviewTitle'),
          description: subscriptionGuard.description || t('appAccess.manualReviewDescription'),
          tone: 'info',
        }
        : subscriptionAccess?.hasPendingChange
          ? {
            title: t('appAccess.pendingChangeTitle'),
            description: subscriptionGuard.description || t('appAccess.pendingChangeDescription'),
            tone: 'info',
          }
          : null;
  const routeNotice = location.state?.notice || null;
  const [refreshKey, setRefreshKey] = useState(0);
  // Pull-to-refresh: drop cached data and remount the open screen so it loads
  // everything fresh from the server.
  const handlePullRefresh = useCallback(() => {
    broadcastStaleData('pull');
    setRefreshKey((value) => value + 1);
  }, []);

  // Back from the background (or back online): reload the open screen too,
  // unless that would throw away work in progress.
  useEffect(() => {
    const handleRefresh = (event) => {
      if (event.detail?.reason === 'pull') return;
      if (!canReloadScreenSafely(window.location.pathname)) return;
      const scrollY = window.scrollY;
      setRefreshKey((value) => value + 1);
      window.setTimeout(() => window.scrollTo({ top: scrollY }), 700);
    };
    window.addEventListener(APP_REFRESH_EVENT, handleRefresh);
    return () => window.removeEventListener(APP_REFRESH_EVENT, handleRefresh);
  }, []);

  return (
    <div className="gradient-bg min-h-[100dvh] overflow-x-clip bg-mist text-ink md:h-screen md:overflow-hidden">
      <div className="flex min-h-[100dvh] max-w-full md:h-screen">
        <Sidebar />
        <div className="flex min-h-[100dvh] min-w-0 flex-1 flex-col overflow-x-clip md:ml-16 md:min-h-0 md:h-screen md:overflow-hidden">
          <Topbar />
          <main className="min-w-0 flex-1 overflow-x-clip px-4 pt-4 pb-[calc(env(safe-area-inset-bottom)+92px)] md:min-h-0 md:overflow-y-auto md:px-6 md:py-8 md:pb-8">
            {!businessId ? (
              <div className="mb-6">
                <Notice
                  title={t('notices.businessRequiredTitle')}
                  description={t('notices.businessRequiredDesc')}
                  tone="warn"
                />
              </div>
            ) : null}
            {routeNotice ? (
              <div className="mb-6">
                <Notice
                  title={routeNotice.title}
                  description={routeNotice.description}
                  tone={routeNotice.tone}
                />
              </div>
            ) : null}
            {showVerificationBanner ? (
              <div className="mb-6 rounded-3xl border border-amber-200 bg-amber-50/90 p-4 shadow-sm dark:border-amber-400/30 dark:bg-amber-500/10">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-700 dark:text-amber-200">
                      {t('auth.emailVerificationBannerEyebrow')}
                    </p>
                    <h2 className="mt-2 font-serif text-xl text-ink">
                      {requiresActivation ? t('auth.activationBannerStaffTitle') : t('auth.activationBannerTitle')}
                    </h2>
                    <p className="mt-2 text-sm text-secondary-600">
                      {requiresActivation ? t('auth.activationBannerStaffDescription') : t('auth.activationBannerDescription')}
                    </p>
                  </div>
                  <Link className="btn-secondary justify-center whitespace-nowrap" to="/app/activate-account">
                    {t('auth.verifyEmailCta')}
                  </Link>
                </div>
              </div>
            ) : null}
            {subscriptionStatusState.isExpired ? (
              <SubscriptionStatusBanner subscription={subscription} />
            ) : null}
            {subscriptionNotice ? (
              <div className="mb-6">
                <Notice
                  title={subscriptionNotice.title}
                  description={subscriptionNotice.description}
                  tone={subscriptionNotice.tone}
                />
                <div className="mt-3">
                  <Link className="btn-secondary justify-center" to={buildSettingsTabPath(SUBSCRIPTION_SETTINGS_TAB)}>
                    {subscriptionNotice.ctaLabel || t('appAccess.manageSubscriptionCta')}
                  </Link>
                </div>
              </div>
            ) : null}
            <Suspense
              fallback={(
                <RouteFallback
                  title="Loading workspace"
                  description="Preparing the next dashboard view and reusing cached business data."
                />
              )}
            >
              {/* Keyed on the workspace too: switching Personal ↔ Business
                  remounts the open screen so its figures load for the new
                  workspace straight away, without touching the filters. */}
              <ScopedRouteBoundary key={`${businessId || 'none'}:${refreshKey}`}>
                <Routes>
                  <Route path="/" element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}><SubscriptionFeatureRoute featureKey="dashboard"><Dashboard /></SubscriptionFeatureRoute></RoleGuard></EmailActivationRequiredRoute>} />
                  <Route path="products" element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}><SubscriptionFeatureRoute featureKey="inventory"><Navigate to="/app/inventory" replace /></SubscriptionFeatureRoute></RoleGuard></EmailActivationRequiredRoute>} />
                  <Route path="inventory" element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}><SubscriptionFeatureRoute featureKey="inventory"><Inventory /></SubscriptionFeatureRoute></RoleGuard></EmailActivationRequiredRoute>} />
                  <Route path="purchases" element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}><SubscriptionFeatureRoute featureKey="purchases"><Purchases /></SubscriptionFeatureRoute></RoleGuard></EmailActivationRequiredRoute>} />
                  <Route path="budgets" element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}><SubscriptionFeatureRoute featureKey="budgets"><Budgets /></SubscriptionFeatureRoute></RoleGuard></EmailActivationRequiredRoute>} />
                  <Route
                    path="orders"
                    element={(
                      <EmailActivationRequiredRoute>
                        <RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}>
                          <SubscriptionFeatureRoute featureKeys={['orders', 'billing', 'sales', 'kitchen']}>
                            {ordersPageElement}
                          </SubscriptionFeatureRoute>
                        </RoleGuard>
                      </EmailActivationRequiredRoute>
                    )}
                  />
                  <Route
                    path="orders/:orderId"
                    element={(
                      <EmailActivationRequiredRoute>
                        <RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}>
                          <SubscriptionFeatureRoute featureKeys={['orders', 'billing', 'sales', 'kitchen']}>
                            {restaurantAddonEnabled ? <RestaurantOrder /> : <Navigate to={salesRoute} replace />}
                          </SubscriptionFeatureRoute>
                        </RoleGuard>
                      </EmailActivationRequiredRoute>
                    )}
                  />
                  <Route
                    path="kitchen"
                    element={(
                      <EmailActivationRequiredRoute>
                        <RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}>
                          <SubscriptionFeatureRoute featureKey="kitchen">
                            {restaurantAddonEnabled ? <Kitchen /> : <Navigate to={salesRoute} replace />}
                          </SubscriptionFeatureRoute>
                        </RoleGuard>
                      </EmailActivationRequiredRoute>
                    )}
                  />
                  <Route
                    path="hotel"
                    element={(
                      <EmailActivationRequiredRoute>
                        <RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}>
                          <SubscriptionFeatureRoute featureKey="frontDesk">
                            {hotelEnabled ? <HotelFrontDesk /> : <Navigate to="/app" replace />}
                          </SubscriptionFeatureRoute>
                        </RoleGuard>
                      </EmailActivationRequiredRoute>
                    )}
                  />
                  <Route
                    path="hotel/rooms"
                    element={(
                      <EmailActivationRequiredRoute>
                        <RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}>
                          <SubscriptionFeatureRoute featureKey="frontDesk">
                            {hotelEnabled ? <HotelRooms /> : <Navigate to="/app" replace />}
                          </SubscriptionFeatureRoute>
                        </RoleGuard>
                      </EmailActivationRequiredRoute>
                    )}
                  />
                  <Route
                    path="hotel/stays/:stayId"
                    element={(
                      <EmailActivationRequiredRoute>
                        <RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}>
                          <SubscriptionFeatureRoute featureKey="frontDesk">
                            {hotelEnabled ? <HotelStay /> : <Navigate to="/app" replace />}
                          </SubscriptionFeatureRoute>
                        </RoleGuard>
                      </EmailActivationRequiredRoute>
                    )}
                  />
                  <Route
                    path="hotel/housekeeping"
                    element={(
                      <EmailActivationRequiredRoute>
                        <RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}>
                          <SubscriptionFeatureRoute featureKey="housekeeping">
                            {hotelEnabled ? <HotelHousekeeping /> : <Navigate to="/app" replace />}
                          </SubscriptionFeatureRoute>
                        </RoleGuard>
                      </EmailActivationRequiredRoute>
                    )}
                  />
                  <Route
                    path="online-orders"
                    element={(
                      <EmailActivationRequiredRoute>
                        <RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}>
                          {onlineStoreEnabled ? (
                            <SubscriptionFeatureRoute featureKey="onlineOrders">
                              <OnlineOrders />
                            </SubscriptionFeatureRoute>
                          ) : (
                            <Navigate to="/app" replace />
                          )}
                        </RoleGuard>
                      </EmailActivationRequiredRoute>
                    )}
                  />
                  {STUDENT_ROUTES.map(({ path, need, Page }) => (
                    <Route
                      key={path}
                      path={path}
                      element={(
                        <EmailActivationRequiredRoute>
                          <RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}>
                            <StudentsRoute need={need}>
                              <Page />
                            </StudentsRoute>
                          </RoleGuard>
                        </EmailActivationRequiredRoute>
                      )}
                    />
                  ))}
                  {GOLD_LOAN_ROUTES.map(({ path, Page }) => (
                    <Route
                      key={path}
                      path={path}
                      element={(
                        <EmailActivationRequiredRoute>
                          <RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}>
                            <GoldLoansRoute>
                              <Page />
                            </GoldLoansRoute>
                          </RoleGuard>
                        </EmailActivationRequiredRoute>
                      )}
                    />
                  ))}
                  <Route path="sales" element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}><SubscriptionFeatureRoute featureKey="sales"><Sales /></SubscriptionFeatureRoute></RoleGuard></EmailActivationRequiredRoute>} />
                  <Route path="pos" element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}><SubscriptionFeatureRoute featureKey="quickPos">{posPageElement}</SubscriptionFeatureRoute></RoleGuard></EmailActivationRequiredRoute>} />
                  <Route
                    path="services"
                    element={(
                      <EmailActivationRequiredRoute>
                        <RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}>
                          <SubscriptionFeatureRoute featureKey="services">
                            {servicesEnabled ? <Services /> : <Navigate to={salesRoute} replace />}
                          </SubscriptionFeatureRoute>
                        </RoleGuard>
                      </EmailActivationRequiredRoute>
                    )}
                  />
                  <Route path="parties" element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}><SubscriptionFeatureRoute featureKey="parties"><Parties /></SubscriptionFeatureRoute></RoleGuard></EmailActivationRequiredRoute>} />
                  <Route path="tables" element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}><SubscriptionFeatureRoute featureKey="tables"><Tables /></SubscriptionFeatureRoute></RoleGuard></EmailActivationRequiredRoute>} />
                  <Route path="scanner" element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}><SubscriptionFeatureRoute featureKeys={['sales', 'quickPos', 'billing']}><PhoneScanner /></SubscriptionFeatureRoute></RoleGuard></EmailActivationRequiredRoute>} />
                  <Route path="billing" element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}><SubscriptionFeatureRoute featureKeys={['billing', 'sales', 'quickPos']}><CashierBilling /></SubscriptionFeatureRoute></RoleGuard></EmailActivationRequiredRoute>} />
                  <Route
                    path="tasks"
                    element={(
                      <EmailActivationRequiredRoute>
                        <RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}>
                          <SubscriptionFeatureRoute featureKey="tasks">
                            <Tasks />
                          </SubscriptionFeatureRoute>
                        </RoleGuard>
                      </EmailActivationRequiredRoute>
                    )}
                  />
                  <Route path="banks" element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}><SubscriptionFeatureRoute featureKey="banks"><Banks /></SubscriptionFeatureRoute></RoleGuard></EmailActivationRequiredRoute>} />
                  <Route path="banks/:bankId/statement" element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}><SubscriptionFeatureRoute featureKey="banks"><BankStatement /></SubscriptionFeatureRoute></RoleGuard></EmailActivationRequiredRoute>} />
                  <Route path="bills/:type/:id" element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}><BillDetailRoute /></RoleGuard></EmailActivationRequiredRoute>} />
                  <Route path="ledger" element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}><SubscriptionFeatureRoute featureKey="reports"><LedgerRedirect /></SubscriptionFeatureRoute></RoleGuard></EmailActivationRequiredRoute>} />
                  <Route path="analytics" element={<Navigate to="/app/reports?tab=overview" replace />} />
                  <Route path="reports" element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}><SubscriptionFeatureRoute featureKey="reports"><Reports /></SubscriptionFeatureRoute></RoleGuard></EmailActivationRequiredRoute>} />
                  {ACCOUNTS_REPORT_PAGES.map(({ path, element }) => (
                    <Route
                      key={path}
                      path={path}
                      element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}><SubscriptionFeatureRoute featureKey="reports">{element}</SubscriptionFeatureRoute></RoleGuard></EmailActivationRequiredRoute>}
                    />
                  ))}
                  <Route path="attendance" element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={['staff']}><SubscriptionFeatureRoute featureKey="attendance"><Attendance /></SubscriptionFeatureRoute></RoleGuard></EmailActivationRequiredRoute>} />
                  <Route path="staff" element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}><SubscriptionFeatureRoute featureKey="staff"><Staff /></SubscriptionFeatureRoute></RoleGuard></EmailActivationRequiredRoute>} />
                  <Route
                    path="staff-salary/:membershipId"
                    element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}><OwnOrManagedStaffSalaryRoute /></RoleGuard></EmailActivationRequiredRoute>}
                  />
                  <Route path="admin" element={<Navigate to="/app/settings" replace />} />
                  <Route
                    path="order-attributes"
                    element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}><SubscriptionFeatureRoute featureKey="order-attributes"><Navigate to={buildSettingsTabPath(ORDER_ATTRIBUTES_SETTINGS_TAB)} replace /></SubscriptionFeatureRoute></RoleGuard></EmailActivationRequiredRoute>}
                  />
                  <Route path="settings" element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}><Settings /></RoleGuard></EmailActivationRequiredRoute>} />
                  <Route path="profile" element={<EmailActivationRequiredRoute><RoleGuard allowedRoles={OWNER_AND_STAFF_ROLES}><StaffOrPersonalProfileRoute /></RoleGuard></EmailActivationRequiredRoute>} />
                  <Route path="invoice/:type/:id" element={<EmailActivationRequiredRoute><InvoiceAccessRoute><Invoice /></InvoiceAccessRoute></EmailActivationRequiredRoute>} />
                  <Route path="activate-account" element={<ActivationOnlyRoute><ActivateAccount /></ActivationOnlyRoute>} />
                </Routes>
              </ScopedRouteBoundary>
            </Suspense>
          </main>
        </div>
      </div>
      <MobileNav />
      <PullToRefresh onRefresh={handlePullRefresh} />
      <SellerStorageFailedNotice enabled={role === 'owner' && onlineStoreEnabled} />
    </div>
  );
}
