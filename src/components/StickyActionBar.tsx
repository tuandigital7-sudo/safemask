import React from 'react';

interface StickyActionBarProps {
  children: React.ReactNode;
}

/**
 * Mobile-first fixed bottom action dock.
 * Ensures Save / Share / Export / Fix buttons are ALWAYS visible above the home indicator
 * without requiring the user to scroll down.
 */
export const StickyActionBar: React.FC<StickyActionBarProps> = ({ children }) => (
  <div className="fixed bottom-0 inset-x-0 z-40 bg-obsidian/92 backdrop-blur-2xl border-t border-luminous-bright/15 px-4 pt-3 safe-bottom shadow-[0_-14px_38px_rgba(2,5,14,0.82)]">
    <div className="max-w-lg mx-auto">{children}</div>
  </div>
);
