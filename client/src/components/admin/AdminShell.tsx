'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  FileSpreadsheet,
  ClipboardList,
  Settings,
  LogOut,
  Printer,
  Loader2,
} from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export interface AdminProfile {
  id: string;
  shopId: string;
  name: string;
  email: string;
  role: 'OWNER' | 'STAFF';
  shop: {
    id: string;
    slug: string;
    name: string;
  };
}

const navItems = [
  { href: '/admin', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/admin/orders', label: 'Orders', icon: ClipboardList },
  { href: '/admin/pricing', label: 'Pricing & Shop', icon: Settings },
  { href: '/admin/reports', label: 'Excel Reports', icon: FileSpreadsheet },
];

export function AdminShell({
  children,
}: {
  children: (admin: AdminProfile) => React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [admin, setAdmin] = useState<AdminProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    apiRequest<{ admin: AdminProfile }>('/admin/auth/me')
      .then((data) => {
        if (active) {
          setAdmin(data.admin);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          router.replace('/admin/login');
        }
      });

    return () => {
      active = false;
    };
  }, [router]);

  async function handleLogout() {
    try {
      await apiRequest('/admin/auth/logout', { method: 'POST' });
    } catch {
      // Clear local route regardless
    }
    router.replace('/admin/login');
  }

  if (loading || !admin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
          Verifying admin session...
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col md:flex-row">
      {/* Sidebar */}
      <aside className="w-full md:w-64 border-b md:border-b-0 md:border-r bg-card flex flex-col">
        <div className="h-16 px-5 border-b flex items-center justify-between">
          <Link href="/admin" className="flex items-center gap-2.5 font-semibold text-foreground">
            <span className="h-8 w-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center">
              <Printer className="h-4 w-4" />
            </span>
            <span>PrintFlow Admin</span>
          </Link>
        </div>

        <nav className="flex-1 p-3 space-y-1 flex md:flex-col overflow-x-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.href === '/admin'
                ? pathname === '/admin'
                : pathname.startsWith(item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium whitespace-nowrap transition-colors',
                  isActive
                    ? 'bg-primary/10 text-primary'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t hidden md:block">
          <div className="text-sm font-medium text-foreground truncate">{admin.name}</div>
          <div className="text-xs text-muted-foreground truncate">{admin.email}</div>
          <div className="mt-2 flex items-center justify-between">
            <Badge variant="outline">{admin.role}</Badge>
            <Button variant="ghost" size="sm" onClick={handleLogout}>
              <LogOut className="h-4 w-4" />
              Logout
            </Button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 border-b bg-card px-6 flex items-center justify-between">
          <div className="text-sm text-muted-foreground">
            Shop: <span className="font-medium text-foreground">{admin.shop.name}</span>
          </div>
          <div className="flex items-center gap-3">
            <Link href="/" className="text-xs text-muted-foreground hover:text-foreground">
              View Customer Portal →
            </Link>
            <Button variant="outline" size="sm" className="md:hidden" onClick={handleLogout}>
              <LogOut className="h-4 w-4" />
              Logout
            </Button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-6xl w-full mx-auto">{children(admin)}</main>
      </div>
    </div>
  );
}
