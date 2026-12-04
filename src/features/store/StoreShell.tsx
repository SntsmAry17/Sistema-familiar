import type { ReactNode } from 'react';
import { StoreNav } from './StoreNav';

export function StoreShell({ children }: { children: ReactNode }) {
  return (
    <div className="store-layout">
      <StoreNav />
      <div className="store-content">{children}</div>
    </div>
  );
}
