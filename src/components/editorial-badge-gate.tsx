import { lazy, Suspense, useEffect, useState } from 'react';
import { hasStoredAdminLogin } from '@/components/admin/use-admin-session';

const EditorialAppBadge = lazy(() => import('@/components/admin/editorial-app-badge'));

/** Visitors never download or run the editorial forecast assessment. */
export function EditorialBadgeGate() {
  const [active, setActive] = useState(false);
  useEffect(() => { setActive(hasStoredAdminLogin()); }, []);
  return active ? <Suspense fallback={null}><EditorialAppBadge /></Suspense> : null;
}