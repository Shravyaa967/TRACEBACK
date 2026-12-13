import { Suspense, lazy, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from '@/lib/auth';
import { ToastProvider } from '@/lib/toast';
import { PublicHeader, SiteFooter, NotFoundBlock } from '@/components/chrome';
import { Spinner } from '@/components/ui';
import type { Role } from '@/lib/types';

/* ── Public pages ─────────────────────────────────────────────────────── */
const LandingPage = lazy(() => import('@/pages/LandingPage'));
const HowItWorksPage = lazy(() => import('@/pages/HowItWorksPage'));
const BrowsePage = lazy(() => import('@/pages/BrowsePage'));
const ReportDetailPage = lazy(() => import('@/pages/ReportDetailPage'));
const SignInPage = lazy(() => import('@/pages/auth/SignInPage'));
const RegisterPage = lazy(() => import('@/pages/auth/RegisterPage'));
const ForgotPasswordPage = lazy(() => import('@/pages/auth/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('@/pages/auth/ResetPasswordPage'));
const VerifyEmailPage = lazy(() => import('@/pages/auth/VerifyEmailPage'));
const PrivacyPage = lazy(() => import('@/pages/legal/PrivacyPage'));
const TermsPage = lazy(() => import('@/pages/legal/TermsPage'));
const ContactPage = lazy(() => import('@/pages/legal/ContactPage'));
const FaqPage = lazy(() => import('@/pages/legal/FaqPage'));
const QrLandingPage = lazy(() => import('@/pages/QrLandingPage'));
const GuestReportPage = lazy(() => import('@/pages/GuestReportPage'));
const TrackPage = lazy(() => import('@/pages/TrackPage'));

/* ── Authenticated pages ──────────────────────────────────────────────── */
const AppLayout = lazy(() => import('@/layouts/AppLayout').then((m) => ({ default: m.AppLayout })));
const DashboardPage = lazy(() => import('@/pages/app/DashboardPage'));
const NewReportPage = lazy(() => import('@/pages/app/NewReportPage'));
const MyReportsPage = lazy(() => import('@/pages/app/MyReportsPage'));
const EditReportPage = lazy(() => import('@/pages/app/EditReportPage'));
const MatchesPage = lazy(() => import('@/pages/app/MatchesPage'));
const MatchDetailPage = lazy(() => import('@/pages/app/MatchDetailPage'));
const ClaimsPage = lazy(() => import('@/pages/app/ClaimsPage'));
const ClaimDetailPage = lazy(() => import('@/pages/app/ClaimDetailPage'));
const MessagesPage = lazy(() => import('@/pages/app/MessagesPage'));
const NotificationsPage = lazy(() => import('@/pages/app/NotificationsPage'));
const RecoveryPage = lazy(() => import('@/pages/app/RecoveryPage'));
const SavedPage = lazy(() => import('@/pages/app/SavedPage'));
const QrTagsPage = lazy(() => import('@/pages/app/QrTagsPage'));
const ProfilePage = lazy(() => import('@/pages/app/ProfilePage'));
const SettingsPage = lazy(() => import('@/pages/app/SettingsPage'));

/* ── Admin pages ──────────────────────────────────────────────────────── */
const AdminHome = lazy(() => import('@/pages/admin/AdminHome'));
const AdminReports = lazy(() => import('@/pages/admin/AdminReports'));
const AdminClaims = lazy(() => import('@/pages/admin/AdminClaims'));
const AdminUsers = lazy(() => import('@/pages/admin/AdminUsers'));
const AdminModeration = lazy(() => import('@/pages/admin/AdminModeration'));
const AdminCustody = lazy(() => import('@/pages/admin/AdminCustody'));
const AdminAnalytics = lazy(() => import('@/pages/admin/AdminAnalytics'));
const AdminAudit = lazy(() => import('@/pages/admin/AdminAudit'));
const AdminSettings = lazy(() => import('@/pages/admin/AdminSettings'));

function FullPageLoader({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-haze-50" role="status">
      <div className="flex flex-col items-center gap-3 text-haze-500">
        <Spinner className="h-8 w-8 text-signal-500" />
        <span className="text-sm">{label}</span>
      </div>
    </div>
  );
}

function RequireAuth({ children, roles }: { children: ReactNode; roles?: Role[] }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <FullPageLoader label="Checking your session…" />;
  if (!user) return <Navigate to="/signin" replace state={{ from: location.pathname + location.search }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

function PublicShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <div className="flex-1">{children}</div>
      <SiteFooter />
    </div>
  );
}

function Page({ children }: { children: ReactNode }) {
  return <Suspense fallback={<FullPageLoader />}>{children}</Suspense>;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <Suspense fallback={<FullPageLoader />}>
            <Routes>
              {/* ── Public ─────────────────────────────────────────────── */}
              <Route
                path="/"
                element={
                  <Page>
                    <PublicShell>
                      <LandingPage />
                    </PublicShell>
                  </Page>
                }
              />
              <Route
                path="/how-it-works"
                element={
                  <Page>
                    <PublicShell>
                      <HowItWorksPage />
                    </PublicShell>
                  </Page>
                }
              />
              <Route
                path="/browse"
                element={
                  <Page>
                    <PublicShell>
                      <BrowsePage />
                    </PublicShell>
                  </Page>
                }
              />
              <Route
                path="/quick-report"
                element={
                  <Page>
                    <PublicShell>
                      <GuestReportPage />
                    </PublicShell>
                  </Page>
                }
              />
              <Route
                path="/track"
                element={
                  <Page>
                    <PublicShell>
                      <TrackPage />
                    </PublicShell>
                  </Page>
                }
              />
              <Route
                path="/reports/:publicId"
                element={
                  <Page>
                    <PublicShell>
                      <ReportDetailPage />
                    </PublicShell>
                  </Page>
                }
              />
              <Route
                path="/t/:publicId"
                element={
                  <Page>
                    <QrLandingPage />
                  </Page>
                }
              />
              <Route
                path="/signin"
                element={
                  <Page>
                    <PublicShell>
                      <SignInPage />
                    </PublicShell>
                  </Page>
                }
              />
              <Route
                path="/register"
                element={
                  <Page>
                    <PublicShell>
                      <RegisterPage />
                    </PublicShell>
                  </Page>
                }
              />
              <Route
                path="/forgot-password"
                element={
                  <Page>
                    <PublicShell>
                      <ForgotPasswordPage />
                    </PublicShell>
                  </Page>
                }
              />
              <Route
                path="/reset-password"
                element={
                  <Page>
                    <PublicShell>
                      <ResetPasswordPage />
                    </PublicShell>
                  </Page>
                }
              />
              <Route
                path="/verify-email"
                element={
                  <Page>
                    <PublicShell>
                      <VerifyEmailPage />
                    </PublicShell>
                  </Page>
                }
              />
              <Route
                path="/privacy"
                element={
                  <Page>
                    <PublicShell>
                      <PrivacyPage />
                    </PublicShell>
                  </Page>
                }
              />
              <Route
                path="/terms"
                element={
                  <Page>
                    <PublicShell>
                      <TermsPage />
                    </PublicShell>
                  </Page>
                }
              />
              <Route
                path="/contact"
                element={
                  <Page>
                    <PublicShell>
                      <ContactPage />
                    </PublicShell>
                  </Page>
                }
              />
              <Route
                path="/faq"
                element={
                  <Page>
                    <PublicShell>
                      <FaqPage />
                    </PublicShell>
                  </Page>
                }
              />

              {/* ── Authenticated application ──────────────────────────── */}
              <Route
                element={
                  <RequireAuth>
                    <Page>
                      <AppLayout />
                    </Page>
                  </RequireAuth>
                }
              >
                <Route path="/dashboard" element={<Page><DashboardPage /></Page>} />
                <Route path="/report/lost" element={<Page><NewReportPage kind="lost" /></Page>} />
                <Route path="/report/found" element={<Page><NewReportPage kind="found" /></Page>} />
                <Route path="/my-reports" element={<Page><MyReportsPage /></Page>} />
                <Route path="/my-reports/:publicId/edit" element={<Page><EditReportPage /></Page>} />
                <Route path="/matches" element={<Page><MatchesPage /></Page>} />
                <Route path="/matches/:matchId" element={<Page><MatchDetailPage /></Page>} />
                <Route path="/claims" element={<Page><ClaimsPage /></Page>} />
                <Route path="/claims/:publicId" element={<Page><ClaimDetailPage /></Page>} />
                <Route path="/messages" element={<Page><MessagesPage /></Page>} />
                <Route path="/messages/:conversationId" element={<Page><MessagesPage /></Page>} />
                <Route path="/notifications" element={<Page><NotificationsPage /></Page>} />
                <Route path="/recovery" element={<Page><RecoveryPage /></Page>} />
                <Route path="/saved" element={<Page><SavedPage /></Page>} />
                <Route path="/qr-tags" element={<Page><QrTagsPage /></Page>} />
                <Route path="/profile" element={<Page><ProfilePage /></Page>} />
                <Route path="/settings" element={<Page><SettingsPage /></Page>} />

                {/* ── Administration ──────────────────────────────────── */}
                <Route
                  path="/admin"
                  element={
                    <RequireAuth roles={['admin', 'moderator']}>
                      <Page>
                        <AdminHome />
                      </Page>
                    </RequireAuth>
                  }
                />
                <Route path="/admin/reports" element={<RequireAuth roles={['admin', 'moderator']}><Page><AdminReports /></Page></RequireAuth>} />
                <Route path="/admin/claims" element={<RequireAuth roles={['admin', 'moderator']}><Page><AdminClaims /></Page></RequireAuth>} />
                <Route path="/admin/users" element={<RequireAuth roles={['admin']}><Page><AdminUsers /></Page></RequireAuth>} />
                <Route path="/admin/moderation" element={<RequireAuth roles={['admin', 'moderator']}><Page><AdminModeration /></Page></RequireAuth>} />
                <Route path="/admin/custody" element={<RequireAuth roles={['admin', 'moderator']}><Page><AdminCustody /></Page></RequireAuth>} />
                <Route path="/admin/analytics" element={<RequireAuth roles={['admin', 'moderator']}><Page><AdminAnalytics /></Page></RequireAuth>} />
                <Route path="/admin/audit" element={<RequireAuth roles={['admin']}><Page><AdminAudit /></Page></RequireAuth>} />
                <Route path="/admin/settings" element={<RequireAuth roles={['admin']}><Page><AdminSettings /></Page></RequireAuth>} />
              </Route>

              <Route
                path="*"
                element={
                  <PublicShell>
                    <NotFoundBlock />
                  </PublicShell>
                }
              />
            </Routes>
          </Suspense>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
