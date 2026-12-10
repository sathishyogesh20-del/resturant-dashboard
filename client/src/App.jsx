import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { SocketProvider } from './context/SocketContext';
import { ToastProvider } from './context/ToastContext';
import { SettingsProvider } from './context/SettingsContext';
import TableSelectPage from './pages/customer/TableSelectPage';
import TableOrderPage from './pages/customer/TableOrderPage';
import AdminAuthGate from './pages/admin/AdminAuthGate';

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <SocketProvider>
          <SettingsProvider>
            <BrowserRouter>
              <Routes>
                <Route path="/" element={<TableSelectPage />} />
                <Route path="/table/:number" element={<TableOrderPage />} />
                <Route path="/admin/*" element={<AdminAuthGate />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </BrowserRouter>
          </SettingsProvider>
        </SocketProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
