import { useEffect, useState } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster, toast } from 'sonner';
import { Protected, Shell } from './components/Layout';
import Login from './features/auth/Login';
import Products from './features/products/Products';
import CartPOS from './features/pos/CartPOS';
import Orders from './features/orders/Orders';
import Dashboard from './features/dashboard/Dashboard';
import Customers from './features/customers/Customers';
import Analytics from './features/analytics/Analytics';
import Settings from './features/settings/Settings';
import ImageAudit from './features/images/ImageAudit';
import { ensureSeeded } from './lib/seed';
import { AuthProvider, useAuth } from './store/AuthContext';

function HomeRedirect() {
  const { user } = useAuth();
  return <Navigate to={user?.role === 'Manager' ? '/dashboard' : '/products'} replace />;
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    ensureSeeded()
      .then(() => setReady(true))
      .catch((e) => setErr(String(e)));
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('sw.js')
        .then((reg) => {
          reg.onupdatefound = () => {
            const installingWorker = reg.installing;
            if (!installingWorker) return;
            installingWorker.onstatechange = () => {
              if (
                installingWorker.state === 'installed' &&
                navigator.serviceWorker.controller
              ) {
                const onReload = async () => {
                  installingWorker.postMessage({ type: 'SKIP_WAITING' });
                  navigator.serviceWorker.addEventListener('controllerchange', () => {
                    window.location.reload();
                  });
                };
                toast('Update available', {
                  action: {
                    label: 'Reload',
                    onClick: onReload,
                  },
                });
              }
            };
          };
        })
        .catch(() => undefined);
    }
  }, []);

  if (err) return <div className="grid h-screen place-items-center bg-canvas text-sm font-semibold text-red-500">{err}</div>;
  if (!ready)
    return (
      <div className="grid h-screen place-items-center bg-canvas">
        <div className="text-center">
          <p className="text-xl font-extrabold text-ink">Sell<span className="text-brand-600">Pilot</span></p>
          <p className="mt-1 text-sm text-muted">Loading offline database…</p>
        </div>
      </div>
    );

  return (
    <AuthProvider>
      <HashRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route element={<Protected />}>
            <Route element={<Shell />}>
              <Route path="/" element={<HomeRedirect />} />
              <Route path="/products" element={<Products />} />
              <Route path="/cart" element={<CartPOS />} />
              <Route path="/orders" element={<Orders />} />
              <Route element={<Protected roles={['Manager']} />}>
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/customers" element={<Customers />} />
                <Route path="/analytics" element={<Analytics />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="/image-audit" element={<ImageAudit />} />
                <Route path="/expenses" element={<Expenses />} />
                <Route path="/suppliers" element={<Suppliers />} />
                <Route path="/purchase-orders" element={<PurchaseOrders />} />
              </Route>
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </HashRouter>
      <Toaster richColors position="top-right" toastOptions={{ style: { borderRadius: 14 } }} />
    </AuthProvider>
  );
}
