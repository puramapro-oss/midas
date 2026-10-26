'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion, useReducedMotion } from 'framer-motion';
import { LayoutDashboard, TrendingUp, FlaskConical, MessageSquare, HelpCircle, PanelsTopLeft } from 'lucide-react';

const items = [
  { label: 'Dashboard', icon: LayoutDashboard, href: '/dashboard' },
  { label: 'Marchés', icon: TrendingUp, href: '/dashboard/markets' },
  { label: 'Simulation', icon: FlaskConical, href: '/dashboard/paper' },
  { label: 'Chat', icon: MessageSquare, href: '/dashboard/chat' },
  { label: 'Modes', icon: PanelsTopLeft, href: '/dashboard/modes' },
  { label: 'Aide', icon: HelpCircle, href: '/dashboard/help' },
];

export default function BottomNav() {
  const pathname = usePathname();
  const reduceMotion = useReducedMotion();

  const isActive = (href: string) => {
    if (href === '/dashboard') return pathname === '/dashboard';
    return pathname.startsWith(href);
  };

  return (
    <nav
      aria-label="Navigation mobile"
      className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-[var(--bg-secondary)]/90 backdrop-blur-xl border-t border-[var(--border-subtle)] bottom-nav"
      data-testid="bottom-nav"
    >
      <div className="flex items-center justify-around h-14">
        {items.map((item) => {
          const active = isActive(item.href);
          return (
            <Link
              key={item.href}
              prefetch={false}
              href={item.href}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              className="relative min-w-0 flex flex-1 flex-col items-center gap-0.5 px-1 py-1.5 rounded-lg transition-colors"
              data-testid={`bottomnav-${item.label.toLowerCase()}`}
            >
              {active && (
                <motion.div
                  layoutId={reduceMotion ? undefined : 'bottomnav-dot'}
                  className="absolute -top-1 w-4 h-[3px] rounded-full bg-[var(--gold-primary)] shadow-[0_0_8px_rgba(255,215,0,0.5)]"
                  transition={{ type: 'spring', stiffness: 400, damping: 28 }}
                />
              )}
              <motion.div
                animate={active && !reduceMotion ? { scale: [1, 1.15, 1] } : { scale: 1 }}
                transition={{ duration: 0.3 }}
              >
                <item.icon
                  className={`w-5 h-5 transition-colors duration-200 ${
                    active ? 'text-[var(--gold-primary)] drop-shadow-[0_0_6px_rgba(255,215,0,0.4)]' : 'text-[var(--text-secondary)]'
                  }`}
                />
              </motion.div>
              <span className={`max-w-full truncate text-xs font-medium transition-colors duration-200 ${
                active ? 'text-[var(--gold-primary)]' : 'text-[var(--text-secondary)]'
              }`}>
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
