import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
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
import Debts from './features/shop/Debts';
import Onboarding from './features/onboarding/Onboarding';
import StoreLayout from './features/store/StoreLayout';
import Shop from './features/store/Shop';
import Checkout from './features/store/Checkout';
import { Account, Profile } from './features/store/Account';
import MyOrders from './features/store/MyOrders';
import OnlineOrders from './features/online/OnlineOrders';
import Deliveries from './features/online/Deliveries';
import Payments from './features/online/Payments';
import Staff from './features/online/Staff';
import { AuthProvider, useAuth } from './store/AuthContext';
import { ConfigProvider, useConfig } from './store/ConfigContext';
import { CartProvider } from './store/CartContext';
import { isManagement } from './lib/permissions';

function HomeRedirect() {
  const { user } = useAuth();
  const to = isManagement(user?.role) ? '/dashboard' : user?.role === 'Delivery' ? '/deliveries' : '/online-orders';
  return <Navigate to={to} replace />;
}

function AppRoutes() {
  const { needsSetup, reload } = useConfig();
  const { refresh } = useAuth();
  const navigate = useNavigate();

  // Stay on the celebration screen until the Manager presses "Enter my system".
  async function finish() {
    await refresh();
    await reload();
    navigate('/staff', { replace: true });
  }
  const setupFirst = <Navigate to="/signup" replace />;

  return (
    <Routes>
      <Route path="/signup" element={needsSetup ? <Onboarding onDone={finish} /> : <Navigate to="/staff" replace />} />
      <Route path="/login" element={needsSetup ? setupFirst : <Login />} />

      {/* Customer website: no staff sign-in */}
      <Route element={needsSetup ? setupFirst : <StoreLayout />}>
        <Route path="/" element={<Shop />} />
        <Route path="/checkout" element={<Checkout />} />
        <Route path="/account" element={<Account />} />
        <Route path="/my-orders" element={<MyOrders />} />
        <Route path="/profile" element={<Profile />} />
      </Route>

      {/* Staff */}
      <Route element={needsSetup ? setupFirst : <Protected />}>
        <Route element={<CartProvider><Shell /></CartProvider>}>
          <Route path="/staff" element={<HomeRedirect />} />
          <Route element={<Protected roles={['Manager', 'Worker']} />}>
            <Route path="/online-orders" element={<OnlineOrders />} />
            <Route path="/products" element={<Products />} />
            <Route path="/cart" element={<CartPOS />} />
            <Route path="/orders" element={<Orders />} />
          </Route>
          <Route element={<Protected roles={['Delivery']} />}>
            <Route path="/deliveries" element={<Deliveries />} />
          </Route>
          <Route element={<Protected roles={['Manager']} />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/customers" element={<Customers />} />
            <Route path="/debts" element={<Debts />} />
            <Route path="/payments" element={<Payments view="confirm" />} />
            <Route path="/refunds" element={<Payments view="refunds" />} />
            <Route path="/team" element={<Staff />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/image-audit" element={<ImageAudit />} />
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js')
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

  return (
    <ConfigProvider>
      <AuthProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AuthProvider>
    </ConfigProvider>
  );
}
