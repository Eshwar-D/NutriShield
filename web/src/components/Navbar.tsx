import React, { useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { getStoredToken, syncAuthToExtension } from '../lib/authBridge';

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
    `text-sm font-medium transition-colors ${
      isActive ? 'text-[#14532D] font-semibold' : 'text-[#4B5563] hover:text-[#111827]'
    }`;

  return (
    <header className="border-b border-[#E5E7EB] bg-[#FFFFFF]">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-3.5">
        <div className="flex items-center gap-8">
          <Link to={hasToken ? '/profile' : '/login'} className="flex items-center gap-2.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#14532D]" />
            <span className="text-base font-semibold tracking-[-0.01em] text-[#111827]">
              NutriShield
            </span>
          </Link>

          <nav aria-label="Primary navigation" className="flex items-center gap-6">
            <NavLink to="/profile" className={navLinkClass}>
              Health Profile
            </NavLink>
            <NavLink to="/store" className={navLinkClass}>
              Demo Store
            </NavLink>
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {hasToken ? (
            <button
              type="button"
              onClick={handleSignOut}
              className="rounded-md border border-[#E5E7EB] bg-[#FAF9F6] px-3.5 py-1.5 text-xs font-semibold text-[#111827] transition-colors hover:border-[#B91C1C] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
            >
              Sign Out
            </button>
          ) : (
            <>
              <NavLink
                to="/login"
                className="text-xs font-semibold text-[#4B5563] hover:text-[#111827]"
              >
                Sign In
              </NavLink>
              <NavLink
                to="/register"
                className="rounded-md bg-[#14532D] px-3.5 py-1.5 text-xs font-semibold text-[#FFFFFF] transition-colors hover:bg-[#166534]"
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
