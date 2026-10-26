'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import {
  LayoutDashboard,
  TrendingUp,
  FlaskConical,
  MessageSquare,
  HelpCircle,
  Settings,
  ChevronLeft,
  ChevronRight,
  Bell,
  PanelsTopLeft,
} from 'lucide-react';
import MidasLogo from './MidasLogo';

const navItems = [
  { label: 'Dashboard', icon: LayoutDashboard, href: '/dashboard', testId: 'sidebar-dashboard' },
  { label: 'Marchés', icon: TrendingUp, href: '/dashboard/markets', testId: 'sidebar-markets' },
  { label: 'Alertes', icon: Bell, href: '/dashboard/alerts', testId: 'sidebar-alerts' },
  { label: 'Simulation', icon: FlaskConical, href: '/dashboard/paper', testId: 'sidebar-paper' },
  { label: 'Backtesting', icon: FlaskConical, href: '/dashboard/backtesting', testId: 'sidebar-backtesting' },
  { label: 'Chat IA', icon: MessageSquare, href: '/dashboard/chat', testId: 'sidebar-chat' },
  { label: 'Modes MIDAS', icon: PanelsTopLeft, href: '/dashboard/modes', testId: 'sidebar-modes' },
];

const bottomItems = [
  // « Guide » retiré : /dashboard/guide est neutralisé (D2=A) et rebondissait
  // sur /dashboard/help — l'entrée « Aide » couvre déjà cette destination.
  { label: 'Aide', icon: HelpCircle, href: '/dashboard/help', testId: 'sidebar-help' },
  { label: 'Paramètres', icon: Settings, href: '/dashboard/settings', testId: 'sidebar-settings' },
];

export default function Sidebar() {
  const [collapsed, setCollapsed] = useState(false);
  const pathname = usePathname();
  const reduceMotion = useReducedMotion();

  const isActive = (href: string) => {
    if (href === '/dashboard') return pathname === '/dashboard';
    return pathname.startsWith(href);
  };

  return (
    <motion.aside
      data-testid="sidebar"
      initial={false}
      animate={{ width: collapsed ? 72 : 240 }}
      transition={{ duration: reduceMotion ? 0 : 0.25, ease: [0.25, 0.46, 0.45, 0.94] }}
      className="hidden md:flex flex-col h-screen sticky top-0 bg-[var(--bg-secondary)]/60 backdrop-blur-xl border-r border-[var(--border-subtle)] z-30"
    >
      {/* Logo */}
      <div className="flex items-center justify-between h-16 px-4 border-b border-[var(--border-subtle)]">
        <AnimatePresence mode="wait">
          {!collapsed && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
            >
              <Link prefetch={false} href="/dashboard" aria-label="Tableau de bord">
                <MidasLogo size="md" glow />
              </Link>
            </motion.div>
          )}
        </AnimatePresence>
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="p-1.5 rounded-lg hover:bg-white/5 transition-colors text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          aria-label={collapsed ? 'Étendre la sidebar' : 'Réduire la sidebar'}
          aria-expanded={!collapsed}
          data-testid="sidebar-toggle"
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      {/* Main nav */}
      <nav aria-label="Navigation principale" className="flex-1 py-4 px-2 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const active = isActive(item.href);
          return (
            <Link
              key={item.href}
              prefetch={false}
              href={item.href}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              data-testid={item.testId}
              className={`relative flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-200 group ${
                active
                  ? 'text-[var(--gold-primary)] bg-[var(--gold-muted)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.04]'
              }`}
            >
              {active && (
                <motion.div
                  layoutId={reduceMotion ? undefined : 'sidebar-active'}
                  className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-full bg-[var(--gold-primary)]"
                  transition={{ type: 'spring', stiffness: 350, damping: 30 }}
                />
              )}
              <item.icon className={`w-5 h-5 shrink-0 ${active ? 'text-[var(--gold-primary)]' : 'group-hover:text-[var(--text-primary)]'}`} />
              <AnimatePresence mode="wait">
                {!collapsed && (
                  <motion.span
                    initial={{ opacity: 0, width: 0 }}
                    animate={{ opacity: 1, width: 'auto' }}
                    exit={{ opacity: 0, width: 0 }}
                    transition={{ duration: 0.15 }}
                    className="whitespace-nowrap overflow-hidden"
                  >
                    {item.label}
                  </motion.span>
                )}
              </AnimatePresence>
            </Link>
          );
        })}
      </nav>

      {/* Bottom nav */}
      {/* Reserve the fixed legal banner's bottom space; links remain clickable. */}
      <div className="pt-4 pb-14 px-2 space-y-1 border-t border-[var(--border-subtle)]">
        {bottomItems.map((item) => {
          const active = isActive(item.href);
          return (
            <Link
              key={item.href}
              prefetch={false}
              href={item.href}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              data-testid={item.testId}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-200 group ${
                active
                  ? 'text-[var(--gold-primary)] bg-[var(--gold-muted)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.04]'
              }`}
            >
              <item.icon className={`w-5 h-5 shrink-0 ${active ? 'text-[var(--gold-primary)]' : 'group-hover:text-[var(--text-primary)]'}`} />
              <AnimatePresence mode="wait">
                {!collapsed && (
                  <motion.span
                    initial={{ opacity: 0, width: 0 }}
                    animate={{ opacity: 1, width: 'auto' }}
                    exit={{ opacity: 0, width: 0 }}
                    transition={{ duration: 0.15 }}
                    className="whitespace-nowrap overflow-hidden"
                  >
                    {item.label}
                  </motion.span>
                )}
              </AnimatePresence>
            </Link>
          );
        })}
      </div>
    </motion.aside>
  );
}
