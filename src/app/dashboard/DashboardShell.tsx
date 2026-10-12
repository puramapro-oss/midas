'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { MotionConfig, useReducedMotion } from 'framer-motion';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import Sidebar from '@/components/layout/Sidebar';
import BottomNav from '@/components/layout/BottomNav';
import Header from '@/components/layout/Header';
import ChatModal from '@/components/chat/ChatModal';
import DisclaimerBanner from '@/components/shared/DisclaimerBanner';
import { useAuth } from '@/hooks/useAuth';
import { createClient } from '@/lib/supabase/client';

const ParticleBackground = dynamic(() => import('@/components/shared/ParticleBackground'), {
  ssr: false,
});

const TutorialOverlay = dynamic(() => import('@/components/shared/TutorialOverlay'), {
  ssr: false,
});

const DailyGiftModal = dynamic(() => import('@/components/shared/DailyGiftModal'), {
  ssr: false,
});

const CinematicIntro = dynamic(() => import('@/components/shared/CinematicIntro'), {
  ssr: false,
});

const AffirmationModal = dynamic(() => import('@/components/shared/AffirmationModal'), {
  ssr: false,
});

const WisdomFooter = dynamic(() => import('@/components/shared/WisdomFooter'), {
  ssr: false,
});

const SpiritualLayer = dynamic(() => import('@/components/shared/SpiritualLayer'), {
  ssr: false,
});

const SubconsciousEngine = dynamic(() => import('@/components/shared/SubconsciousEngine'), {
  ssr: false,
});

export default function DashboardShell({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  if (!auth.user) return <main id="contenu-principal" className="p-6 text-white" role={auth.loading ? 'status' : 'alert'}>
    {auth.loading ? 'Vérification de la session…' : <>Session expirée. <Link href="/login" className="underline">Se reconnecter</Link></>}
  </main>;
  return <MotionConfig reducedMotion="user"><DashboardSession key={auth.user.id} auth={auth}>{children}</DashboardSession></MotionConfig>;
}

function DashboardSession({ children, auth }: { children: React.ReactNode; auth: ReturnType<typeof useAuth> }) {
  const { profile, loading, user } = auth;
  const reduceMotion = useReducedMotion();
  const router = useRouter();
  const [chatOpen, setChatOpen] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [showIntro, setShowIntro] = useState(() => {
    try { return typeof window !== 'undefined' && !localStorage.getItem('midas-intro-seen'); }
    catch { return false; }
  });

  // Redirect to onboarding if not completed
  useEffect(() => {
    if (!loading && profile && !profile.onboarding_completed) {
      router.replace('/onboarding');
    }
  }, [loading, profile, router]);

  useEffect(() => {
    if (loading || !profile?.onboarding_completed || !user) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void (async () => {
      try {
        const { data, error } = await createClient().from('profiles').select('tutorial_completed').eq('id', user.id).single();
        if (!cancelled && !error && data && !data.tutorial_completed) {
          timer = setTimeout(() => { if (!cancelled) setShowTutorial(true); }, 1500);
        }
      } catch { /* Optional tutorial unavailable; no confirmation inferred. */ }
    })();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [loading, profile?.onboarding_completed, user]);

  return (
    <div className="trading relative min-h-screen bg-[var(--bg-primary)] text-white flex" data-testid="dashboard-layout">
      {/* Ambient particles */}
      <div className="fixed inset-0 z-0 pointer-events-none" aria-hidden="true">
        {!reduceMotion && <ParticleBackground variant="dashboard" />}
      </div>

      {/* Sidebar — desktop only */}
      <Sidebar />

      {/* Subliminal empowering words */}
      {!reduceMotion && <SubconsciousEngine />}

      {/* Main content area */}
      <div className="relative z-10 flex-1 flex flex-col min-h-screen min-w-0">
        <Header
          profile={profile}
          onOpenChat={() => setChatOpen((prev) => !prev)}
        />
        <main id="contenu-principal" tabIndex={-1} className="flex-1 p-4 md:p-6 pb-20 md:pb-6 outline-none">
          <SpiritualLayer>
            {children}
          </SpiritualLayer>
          <WisdomFooter />
        </main>
      </div>

      {/* Affirmation modal — once per session */}
      <AffirmationModal />

      {/* Bottom nav — mobile only */}
      <BottomNav />

      {/* Chat modal — accessible from every dashboard page */}
      <ChatModal isOpen={chatOpen} onClose={() => setChatOpen(false)} />

      <DisclaimerBanner />

      {/* Daily gift modal — shows once per day */}
      <DailyGiftModal />

      {/* Interactive tutorial — first login only */}
      {showTutorial && user && (
        <TutorialOverlay
          userId={user.id}
          onComplete={() => setShowTutorial(false)}
        />
      )}

      {/* Cinematic intro — first visit only */}
      {showIntro && !reduceMotion && (
        <CinematicIntro onComplete={() => setShowIntro(false)} />
      )}
    </div>
  );
}
