import React, { useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { getStoredToken, syncAuthToExtension } from '../lib/authBridge';
import { NutriShieldLogo } from './NutriShieldLogo';

export const Navbar: React.FC = () => {
  const navigate = useNavigate();
  const [hasToken, setHasToken] = useState<boolean>(() => Boolean(getStoredToken()));

  useEffect(() => {
    const syncState = () => setHasToken(Boolean(getStoredToken()));
    window.addEventListener('nutrishield:web-auth-changed', syncState);
    window.addEventListener('storage', syncState);
    return () => {
      window.removeEventListener('nutrishield:web-auth-changed', syncState);
      window.removeEventListener('storage', syncState);
    };
  }, []);

  const handleSignOut = () => {
    syncAuthToExtension(null);
    navigate('/login');
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `text-[15px] font-medium transition-colors ${
      isActive ? 'text-[#134E2A] font-semibold' : 'text-[#475569] hover:text-[#0F172A]'
    }`;

  return (
    <header className="sticky top-0 z-30 border-b border-[#E2E0D8] bg-[#FFFFFF]/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
        <div className="flex items-center gap-8">
          <Link to="/" className="flex items-center">
            <NutriShieldLogo size="md" />
          </Link>

          <nav aria-label="Primary navigation" className="flex flex-wrap items-center gap-4 sm:gap-6">
            <NavLink to="/" end className={navLinkClass}>
              Home
            </NavLink>
            <NavLink to="/store" className={navLinkClass}>
              Catalog
            </NavLink>
            <NavLink to="/scanner" className={navLinkClass}>
              Label OCR Scanner
            </NavLink>
            <NavLink to="/profile" className={navLinkClass}>
              Health Profile
            </NavLink>
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {hasToken ? (
            <button
              type="button"
              onClick={handleSignOut}
              className="rounded-lg border border-[#E2E0D8] bg-[#F2EFE9] px-4 py-2 text-sm font-semibold text-[#0F172A] transition-colors hover:border-[#FECACA] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
            >
              Sign Out
            </button>
          ) : (
            <>
              <NavLink
                to="/login"
                className="px-2 py-1.5 text-sm font-semibold text-[#475569] hover:text-[#0F172A]"
              >
                Sign In
              </NavLink>
              <NavLink
                to="/register"
                className="rounded-lg bg-[#134E2A] px-4 py-2 text-sm font-semibold text-[#FFFFFF] transition-colors hover:bg-[#166534]"
              >
                Create Account
              </NavLink>
            </>
          )}
        </div>
      </div>
    </header>
  );
};
