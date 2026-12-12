import React from 'react';
import { Link } from 'react-router-dom';

export const Store: React.FC = () => {
  return (
    <div className="mx-auto max-w-4xl px-6 py-10">
      <section className="rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-7">
        <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#14532D]">
          Demo Quick-Commerce Storefront
        </div>
        <h1 className="mt-1.5 text-xl font-semibold text-[#111827]">
          Storefront Integration Placeholder
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#4B5563]">
          The 26-product Indian CPG catalog and interactive shopping basket (with{' '}
          <code className="font-mono text-xs text-[#111827]">data-ns-*</code> hooks and{' '}
          <code className="font-mono text-xs text-[#111827]">#ns-cart-container</code>)
          will be mounted here by Module 2. Your saved Health Profile is already synced
          with the NutriShield extension.
        </p>

        <div className="mt-6">
          <Link
            to="/profile"
            className="inline-block rounded-md bg-[#14532D] px-4 py-2 text-xs font-semibold text-[#FFFFFF] transition-colors hover:bg-[#166534]"
          >
            Back to Health Profile
          </Link>
        </div>
      </section>
    </div>
  );
};
