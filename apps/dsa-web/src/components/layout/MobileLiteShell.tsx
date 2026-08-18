import type React from 'react';
import { BarChart3, LineChart, LogOut, Search, Star } from 'lucide-react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useUiLanguage } from '../../contexts/UiLanguageContext';
import { cn } from '../../utils/cn';
import { ThemeToggle } from '../theme/ThemeToggle';

type MobileLiteShellProps = {
  children?: React.ReactNode;
};

const NAV_ITEMS = [
  { to: '/', label: '自选', icon: Star, exact: true },
  { to: '/analysis', label: '分析', icon: LineChart },
  { to: '/screening', label: '选股', icon: Search },
  { to: '/backtest', label: '回测', icon: BarChart3 },
];

const PAGE_TITLES: Record<string, string> = {
  '/': '自选股',
  '/analysis': '分析',
  '/reports': '报告',
  '/screening': '选股',
  '/backtest': '回测',
};

export const MobileLiteShell: React.FC<MobileLiteShellProps> = ({ children }) => {
  const { authEnabled, logout } = useAuth();
  const { t } = useUiLanguage();
  const location = useLocation();

  return (
    <div className="mobile-lite-shell min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-border bg-background">
        <div className="mx-auto flex h-12 max-w-6xl items-center justify-between px-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <BarChart3 className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>{PAGE_TITLES[location.pathname] || 'A股分析'}</span>
          </div>
          <div className="flex items-center gap-1">
            <ThemeToggle
              iconOnly
              triggerClassName="inline-flex h-9 w-9 items-center justify-center rounded-md text-secondary-text transition-colors hover:bg-hover hover:text-foreground"
              triggerActiveClassName="bg-hover text-foreground"
            />
            {authEnabled ? (
              <button
                type="button"
                onClick={() => void logout()}
                className="inline-flex h-9 w-9 items-center justify-center rounded-md text-secondary-text transition-colors hover:bg-hover hover:text-foreground"
                aria-label={t('layout.logout')}
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      </header>

      <main className="mx-auto min-h-0 w-full max-w-6xl px-2 pb-[calc(4.5rem+env(safe-area-inset-bottom))] pt-2 sm:px-4">
        {children ?? <Outlet />}
      </main>

      <nav
        className="fixed inset-x-0 bottom-0 z-50 border-t border-border bg-background pb-[env(safe-area-inset-bottom)]"
        aria-label={t('layout.mainNav')}
      >
        <div className="mx-auto grid h-16 max-w-md grid-cols-4">
          {NAV_ITEMS.map(({ to, label, icon: Icon, exact }) => (
            <NavLink
              key={to}
              to={to}
              end={exact}
              className={({ isActive }) => cn(
                'flex min-w-0 flex-col items-center justify-center gap-1 text-[11px] text-secondary-text outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan/40',
                isActive ? 'font-medium text-primary' : 'hover:text-foreground',
              )}
            >
              <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
};
