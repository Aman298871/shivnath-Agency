import React from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { RealTimeProvider } from './context/RealTimeContext';

import AdminLayout from './components/layout/AdminLayout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Orders from './pages/Orders';
import Customers from './pages/Customers';
import Franchises from './pages/Franchises';
import FSSAIVerificationReview from './pages/FSSAIVerificationReview';
import Products from './pages/Products';
import MoqDelivery from './pages/MoqDelivery';
import Billing from './pages/Billing';
import Employees from './pages/Employees';
import Reports from './pages/Reports';
import AuditLogs from './pages/AuditLogs';
import PlantStock from './pages/PlantStock';
import Quotations from './pages/Quotations';
import CustomPackRequests from './pages/CustomPackRequests';
import LeadsFollowups from './pages/LeadsFollowups';
import BomRecipeMaster from './pages/BomRecipeMaster';
import Suppliers from './pages/Suppliers';
import StaffPerformance from './pages/StaffPerformance';
import ChatbotBuilder from './pages/ChatbotBuilder';
import CustomerInquiries from './pages/CustomerInquiries';
import UserDirectory from './pages/UserDirectory';
import Notifications from './pages/Notifications';
import Settings from './pages/Settings';
import { ShieldAlert } from 'lucide-react';
import ErrorBoundary from './components/common/ErrorBoundary';

const ProtectedRoute = ({ children, module, action = 'view' }) => {
  const { isAuthenticated, isLoading, hasPermission } = useAuth();

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center space-y-3">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-sky-600 border-t-transparent" />
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Validating Security Credentials...
          </p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (module && !hasPermission(module, action)) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 border border-rose-200 mb-4">
          <ShieldAlert className="h-8 w-8" />
        </div>
        <h2 className="text-lg font-bold text-slate-900">Access Restricted</h2>
        <p className="mt-1 text-xs text-slate-500 max-w-sm">
          Your administrative account does not possess the granular privilege ({module}:{action}) required to access this module.
        </p>
      </div>
    );
  }

  return <RouteScopedBoundary>{children}</RouteScopedBoundary>;
};

const RouteScopedBoundary = ({ children }) => {
  const { pathname } = useLocation();
  return <ErrorBoundary resetKey={pathname}>{children}</ErrorBoundary>;
};

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <RealTimeProvider>
          <Routes>
            <Route path="/login" element={<Login />} />

            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <ErrorBoundary>
                    <AdminLayout />
                  </ErrorBoundary>
                </ProtectedRoute>
              }
            >
              <Route index element={<ErrorBoundary><Dashboard /></ErrorBoundary>} />
              <Route path="orders" element={<ProtectedRoute module="orders"><ErrorBoundary><Orders /></ErrorBoundary></ProtectedRoute>} />
              <Route path="customers" element={<ProtectedRoute module="customers"><ErrorBoundary><Customers /></ErrorBoundary></ProtectedRoute>} />
              <Route path="leads" element={<ProtectedRoute module="customers"><ErrorBoundary><LeadsFollowups /></ErrorBoundary></ProtectedRoute>} />
              <Route path="franchises" element={<ProtectedRoute module="dealers"><ErrorBoundary><Franchises /></ErrorBoundary></ProtectedRoute>} />
              <Route path="fssai-review" element={<ProtectedRoute module="dealers"><ErrorBoundary><FSSAIVerificationReview /></ErrorBoundary></ProtectedRoute>} />
              <Route path="users" element={<ProtectedRoute module="customers"><ErrorBoundary><UserDirectory /></ErrorBoundary></ProtectedRoute>} />
              <Route path="products" element={<ProtectedRoute module="products"><ErrorBoundary><Products /></ErrorBoundary></ProtectedRoute>} />
              <Route path="bom-recipes" element={<ProtectedRoute module="products"><ErrorBoundary><BomRecipeMaster /></ErrorBoundary></ProtectedRoute>} />
              <Route path="suppliers" element={<ProtectedRoute module="inventory"><ErrorBoundary><Suppliers /></ErrorBoundary></ProtectedRoute>} />
              <Route path="plant-stock" element={<ProtectedRoute module="inventory"><ErrorBoundary><PlantStock /></ErrorBoundary></ProtectedRoute>} />
              <Route path="quotations" element={<ProtectedRoute module="billing"><ErrorBoundary><Quotations /></ErrorBoundary></ProtectedRoute>} />
              <Route path="custom-pack-requests" element={<ProtectedRoute module="billing"><ErrorBoundary><CustomPackRequests /></ErrorBoundary></ProtectedRoute>} />
              <Route path="moq-delivery" element={<ProtectedRoute module="moq"><ErrorBoundary><MoqDelivery /></ErrorBoundary></ProtectedRoute>} />
              <Route path="billing" element={<ProtectedRoute module="billing"><ErrorBoundary><Billing /></ErrorBoundary></ProtectedRoute>} />
              <Route path="employees" element={<ProtectedRoute module="employees" action="manage"><ErrorBoundary><Employees /></ErrorBoundary></ProtectedRoute>} />
              <Route path="staff-performance" element={<ProtectedRoute module="employees" action="manage"><ErrorBoundary><StaffPerformance /></ErrorBoundary></ProtectedRoute>} />
              <Route path="chatbot-builder" element={<ProtectedRoute module="customers"><ErrorBoundary><ChatbotBuilder /></ErrorBoundary></ProtectedRoute>} />
              <Route path="inquiries" element={<ProtectedRoute module="customers"><ErrorBoundary><CustomerInquiries /></ErrorBoundary></ProtectedRoute>} />
              <Route path="notifications" element={<ErrorBoundary><Notifications /></ErrorBoundary>} />
              <Route path="reports" element={<ProtectedRoute module="reports"><ErrorBoundary><Reports /></ErrorBoundary></ProtectedRoute>} />
              <Route path="activity" element={<ProtectedRoute module="activity"><ErrorBoundary><AuditLogs /></ErrorBoundary></ProtectedRoute>} />
              <Route path="settings" element={<ProtectedRoute module="employees" action="manage"><ErrorBoundary><Settings /></ErrorBoundary></ProtectedRoute>} />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </RealTimeProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
