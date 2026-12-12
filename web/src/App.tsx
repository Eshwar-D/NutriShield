import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Navbar } from './components/Navbar';
import { Login } from './pages/Login';
import { Register } from './pages/Register';
import { Profile } from './pages/Profile';
import { Store } from './pages/Store';
import { getStoredToken } from './lib/authBridge';

export const App: React.FC = () => {
  const defaultRoute = getStoredToken() ? '/profile' : '/login';

  return (
    <BrowserRouter>
      <div className="min-h-screen bg-[#FAF9F6] text-[#111827]">
        <Navbar />
        <main>
          <Routes>
            <Route path="/" element={<Navigate to={defaultRoute} replace />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/store" element={<Store />} />
            <Route path="*" element={<Navigate to={defaultRoute} replace />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
};

export default App;
