import type React from 'react';
import { lazy } from 'react';
import { BrowserRouter as Router, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ApiErrorAlert } from './components/common/ApiErrorAlert';
import { MobileLiteShell } from './components/layout/MobileLiteShell';
import {
  PageLoadingFallback,
  RouteOutletBoundary,
  StandaloneRouteBoundary,
} from './components/layout/RouteBoundary';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { UiLanguageProvider, useUiLanguage } from './contexts/UiLanguageContext';
import './App.css';
import './mobile-lite.css';

const MobileWatchlistPage = lazy(() => import('./pages/mobile/MobileWatchlistPage'));
const MobileAnalysisPage = lazy(() => import('./pages/mobile/MobileAnalysisPage'));
const MobileReportsPage = lazy(() => import('./pages/mobile/MobileReportsPage'));
const StockScreeningPage = lazy(() => import('./pages/StockScreeningPage'));
const BacktestPage = lazy(() => import('./pages/BacktestPage'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));

const MobileLiteAppContent: React.FC = () => {
  const location = useLocation();
  const { authEnabled, loggedIn, isLoading, loadError, refreshStatus } = useAuth();
  const { t } = useUiLanguage();

  if (isLoading) {
    return <PageLoadingFallback />;
  }

  if (loadError) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-base px-4">
        <div className="w-full max-w-lg">
          <ApiErrorAlert error={loadError} />
        </div>
        <button type="button" className="btn-primary" onClick={() => void refreshStatus()}>
          {t('common.retry')}
        </button>
      </div>
    );
  }

  if (authEnabled && !loggedIn) {
    if (location.pathname === '/login') {
      return (
        <StandaloneRouteBoundary>
          <LoginPage />
        </StandaloneRouteBoundary>
      );
    }
    const redirect = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?redirect=${redirect}`} replace />;
  }

  if (location.pathname === '/login') {
    return <Navigate to="/" replace />;
  }

  return (
    <Routes>
      <Route
        element={(
          <MobileLiteShell>
            <RouteOutletBoundary />
          </MobileLiteShell>
        )}
      >
        <Route path="/" element={<MobileWatchlistPage />} />
        <Route path="/analysis" element={<MobileAnalysisPage />} />
        <Route path="/reports" element={<MobileReportsPage />} />
        <Route path="/screening" element={<StockScreeningPage />} />
        <Route path="/backtest" element={<BacktestPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
};

const MobileLiteApp: React.FC = () => (
  <UiLanguageProvider>
    <Router>
      <AuthProvider>
        <MobileLiteAppContent />
      </AuthProvider>
    </Router>
  </UiLanguageProvider>
);

export default MobileLiteApp;
