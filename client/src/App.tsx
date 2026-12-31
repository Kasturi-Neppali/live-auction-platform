import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, RouterProvider, useRouteError } from 'react-router';
import { RequireAuth } from './auth/RequireAuth';
import { Layout, PageContainer } from './components/Layout';
import { Spinner } from './components/ui/Spinner';
import { ErrorState } from './components/ui/States';
import HomePage from './pages/HomePage';
import NotFoundPage from './pages/NotFoundPage';

// Route-level code splitting keeps the first load small; charts only load for dashboards.
const BrowsePage = lazy(() => import('./pages/BrowsePage'));
const AuctionPage = lazy(() => import('./pages/AuctionPage'));
const SellPage = lazy(() => import('./pages/SellPage'));
const BuyerDashboard = lazy(() => import('./pages/dashboard/BuyerDashboard'));
const SellerDashboard = lazy(() => import('./pages/dashboard/SellerDashboard'));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'));
const CheckoutPage = lazy(() => import('./pages/CheckoutPage'));
const SellerProfilePage = lazy(() => import('./pages/SellerProfilePage'));
const AdminPage = lazy(() => import('./pages/admin/AdminPage'));
const LoginPage = lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.RegisterPage })));

function Loading() {
  return (
    <div className="grid min-h-[50vh] place-items-center text-ink-muted">
      <Spinner label="Loading page" />
    </div>
  );
}
const page = (el: ReactNode) => <Suspense fallback={<Loading />}>{el}</Suspense>;
const authed = (el: ReactNode, role?: 'admin') => page(<RequireAuth role={role}>{el}</RequireAuth>);

function RouteError() {
  const error = useRouteError();
  return (
    <PageContainer>
      <ErrorState title="This page hit a problem" error={error instanceof Error ? error : new Error('Unexpected error')} onRetry={() => window.location.reload()} />
    </PageContainer>
  );
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    errorElement: <RouteError />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/auctions', element: page(<BrowsePage />) },
      { path: '/auctions/:id', element: page(<AuctionPage />) },
      { path: '/sellers/:id', element: page(<SellerProfilePage />) },
      { path: '/login', element: page(<LoginPage />) },
      { path: '/register', element: page(<RegisterPage />) },
      { path: '/sell', element: authed(<SellPage />) },
      { path: '/sell/:id/edit', element: authed(<SellPage />) },
      { path: '/dashboard', element: authed(<BuyerDashboard />) },
      { path: '/dashboard/selling', element: authed(<SellerDashboard />) },
      { path: '/notifications', element: authed(<NotificationsPage />) },
      { path: '/checkout/:id', element: authed(<CheckoutPage />) },
      { path: '/admin', element: authed(<AdminPage />, 'admin') },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
