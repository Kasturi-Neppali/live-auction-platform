import * as DM from '@radix-ui/react-dropdown-menu';
import { LayoutDashboard, LogOut, Menu, Moon, Plus, Shield, ShoppingBag, Store, Sun, Bell } from 'lucide-react';
import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { cn } from '@/lib/cn';
import { useTheme } from '@/theme/ThemeProvider';
import { Logo } from './Logo';
import { NotificationBell } from './Notifications';
import { buttonClass } from './ui/Button';
import { Drawer } from './ui/Dialog';

const navClass = ({ isActive }: { isActive: boolean }) =>
  cn('rounded-lg px-3 py-2 text-sm font-medium transition-colors', isActive ? 'text-ink' : 'text-ink-muted hover:text-ink');

export function ThemeToggle({ className }: { className?: string }) {
  const { theme, toggle } = useTheme();
  return (
    <button onClick={toggle} className={cn('grid h-10 w-10 place-items-center rounded-[10px] text-ink-muted hover:bg-sunken hover:text-ink', className)} aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}>
      {theme === 'dark' ? <Sun className="h-[18px] w-[18px]" aria-hidden /> : <Moon className="h-[18px] w-[18px]" aria-hidden />}
    </button>
  );
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

export function Header() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  const onLogout = async () => {
    await logout();
    navigate('/');
  };

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-canvas/90 backdrop-blur-md supports-[backdrop-filter]:bg-canvas/75">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-4 sm:px-6">
        <Logo />
        <nav className="ml-6 hidden items-center gap-1 md:flex" aria-label="Main">
          <NavLink to="/auctions" className={navClass}>
            Browse
          </NavLink>
          <NavLink to="/auctions?status=upcoming" className={() => navClass({ isActive: false })}>
            Upcoming
          </NavLink>
          {user && (
            <NavLink to="/dashboard" end className={navClass}>
              My bids
            </NavLink>
          )}
          {user?.role === 'admin' && (
            <NavLink to="/admin" className={navClass}>
              Admin
            </NavLink>
          )}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <Link to="/sell" className={buttonClass('primary', 'sm', 'mr-1 hidden h-9 sm:inline-flex')}>
            <Plus className="h-4 w-4" aria-hidden /> Sell an item
          </Link>
          <ThemeToggle className="hidden sm:grid" />
          {user ? (
            <>
              <NotificationBell />
              <DM.Root>
                <DM.Trigger className="ml-1 hidden h-9 w-9 place-items-center rounded-full bg-brand-soft text-[13px] font-semibold text-brand-text ring-offset-2 hover:ring-2 hover:ring-line md:grid" aria-label="Account menu">
                  {initials(user.name)}
                </DM.Trigger>
                <DM.Portal>
                  <DM.Content align="end" sideOffset={8} className="z-50 min-w-56 rounded-xl border border-line bg-surface p-1.5 shadow-lift">
                    <div className="px-2.5 py-2">
                      <p className="text-sm font-semibold">{user.name}</p>
                      <p className="truncate text-xs text-ink-subtle">{user.email}</p>
                    </div>
                    <DM.Separator className="my-1 h-px bg-line" />
                    {[
                      { to: '/dashboard', label: 'Buying', icon: ShoppingBag },
                      { to: '/dashboard/selling', label: 'Selling', icon: Store },
                      { to: '/notifications', label: 'Notifications', icon: Bell },
                      ...(user.role === 'admin' ? [{ to: '/admin', label: 'Admin console', icon: Shield }] : []),
                    ].map((i) => (
                      <DM.Item key={i.to} asChild>
                        <Link to={i.to} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-ink outline-none data-[highlighted]:bg-sunken">
                          <i.icon className="h-4 w-4 text-ink-subtle" aria-hidden /> {i.label}
                        </Link>
                      </DM.Item>
                    ))}
                    <DM.Separator className="my-1 h-px bg-line" />
                    <DM.Item onSelect={onLogout} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-ink outline-none data-[highlighted]:bg-sunken">
                      <LogOut className="h-4 w-4 text-ink-subtle" aria-hidden /> Sign out
                    </DM.Item>
                  </DM.Content>
                </DM.Portal>
              </DM.Root>
            </>
          ) : (
            <div className="hidden items-center gap-1 md:flex">
              <Link to="/login" className={buttonClass('ghost', 'sm', 'h-9')}>
                Sign in
              </Link>
              <Link to="/register" className={buttonClass('outline', 'sm', 'h-9')}>
                Create account
              </Link>
            </div>
          )}
          <button className="grid h-10 w-10 place-items-center rounded-[10px] text-ink hover:bg-sunken md:hidden" onClick={() => setMenuOpen(true)} aria-label="Open menu">
            <Menu className="h-5 w-5" aria-hidden />
          </button>
        </div>
      </div>

      <Drawer open={menuOpen} onOpenChange={setMenuOpen} title="Menu" side="right">
        <nav className="flex flex-col gap-1" aria-label="Mobile" onClick={() => setMenuOpen(false)}>
          <Link to="/auctions" className="rounded-lg px-3 py-2.5 font-medium hover:bg-sunken">Browse live auctions</Link>
          <Link to="/auctions?status=upcoming" className="rounded-lg px-3 py-2.5 font-medium hover:bg-sunken">Upcoming</Link>
          <Link to="/sell" className="rounded-lg px-3 py-2.5 font-medium hover:bg-sunken">Sell an item</Link>
          {user ? (
            <>
              <div className="my-2 h-px bg-line" />
              <Link to="/dashboard" className="flex items-center gap-2 rounded-lg px-3 py-2.5 hover:bg-sunken"><LayoutDashboard className="h-4 w-4" aria-hidden /> Buying</Link>
              <Link to="/dashboard/selling" className="flex items-center gap-2 rounded-lg px-3 py-2.5 hover:bg-sunken"><Store className="h-4 w-4" aria-hidden /> Selling</Link>
              <Link to="/notifications" className="flex items-center gap-2 rounded-lg px-3 py-2.5 hover:bg-sunken"><Bell className="h-4 w-4" aria-hidden /> Notifications</Link>
              {user.role === 'admin' && <Link to="/admin" className="flex items-center gap-2 rounded-lg px-3 py-2.5 hover:bg-sunken"><Shield className="h-4 w-4" aria-hidden /> Admin console</Link>}
              <button onClick={onLogout} className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-left hover:bg-sunken"><LogOut className="h-4 w-4" aria-hidden /> Sign out</button>
            </>
          ) : (
            <>
              <div className="my-2 h-px bg-line" />
              <Link to="/login" className={buttonClass('outline', 'md')}>Sign in</Link>
              <Link to="/register" className={buttonClass('primary', 'md', 'mt-2')}>Create account</Link>
            </>
          )}
        </nav>
        <div className="mt-6 flex items-center justify-between rounded-xl bg-sunken px-3 py-2">
          <span className="text-sm text-ink-muted">Theme</span>
          <ThemeToggle />
        </div>
      </Drawer>
    </header>
  );
}
