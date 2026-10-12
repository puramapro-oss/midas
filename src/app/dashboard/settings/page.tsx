'use client';

import { useEffect, useState, useRef } from 'react';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import { User, TrendingUp, Bell, Palette, Database, Save, Mic, AlertCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Tabs } from '@/components/ui/Tabs';
import { useAuth } from '@/hooks/useAuth';
import { createClient } from '@/lib/supabase/client';
import ProfilTab from '@/components/settings/ProfilTab';
import TradingTab from '@/components/settings/TradingTab';
import NotificationsTab from '@/components/settings/NotificationsTab';
import InterfaceTab from '@/components/settings/InterfaceTab';
import VoiceSettings from '@/components/settings/VoiceSettings';
import DataTab from '@/components/settings/DataTab';

const TABS = [
  { id: 'profil', label: 'Profil', icon: <User className="h-4 w-4" /> },
  { id: 'trading', label: 'Trading', icon: <TrendingUp className="h-4 w-4" /> },
  { id: 'notifications', label: 'Notifications', icon: <Bell className="h-4 w-4" /> },
  { id: 'interface', label: 'Interface', icon: <Palette className="h-4 w-4" /> },
  { id: 'voix', label: 'Voix', icon: <Mic className="h-4 w-4" /> },
  { id: 'donnees', label: 'Données', icon: <Database className="h-4 w-4" /> },
];

// Préférences purement client (pas de colonne DB dédiée) : persistées en
// localStorage pour que "Sauvegarder" fonctionne réellement sur cet appareil,
// sans inventer de migration pour des réglages cosmétiques.
const LOCAL_PREFS_KEY = 'midas_settings_local_prefs';

interface LocalPrefs {
  defaultSl: number;
  defaultTp: number;
  timezone: string;
  compactMode: boolean;
  animations: boolean;
  sounds: boolean;
}

const DEFAULT_LOCAL_PREFS: LocalPrefs = {
  defaultSl: 3,
  defaultTp: 6,
  timezone: 'Europe/Paris',
  compactMode: false,
  animations: true,
  sounds: false,
};

function readLocalPrefs(userId: string): LocalPrefs {
  try {
    const raw = localStorage.getItem(`${LOCAL_PREFS_KEY}:${userId}`);
    if (!raw) return DEFAULT_LOCAL_PREFS;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return DEFAULT_LOCAL_PREFS;
    return {
      defaultSl: typeof parsed.defaultSl === 'number' && parsed.defaultSl >= 1 && parsed.defaultSl <= 15 ? parsed.defaultSl : DEFAULT_LOCAL_PREFS.defaultSl,
      defaultTp: typeof parsed.defaultTp === 'number' && parsed.defaultTp >= 1 && parsed.defaultTp <= 30 ? parsed.defaultTp : DEFAULT_LOCAL_PREFS.defaultTp,
      timezone: ['Europe/Paris','Europe/London','America/New_York','Asia/Tokyo'].includes(parsed.timezone) ? parsed.timezone : DEFAULT_LOCAL_PREFS.timezone,
      compactMode: parsed.compactMode === true, animations: parsed.animations !== false, sounds: parsed.sounds === true,
    };
  } catch {
    return DEFAULT_LOCAL_PREFS;
  }
}

export default function SettingsPage() {
  const auth = useAuth();
  if (!auth.user) return <p role={auth.loading ? 'status' : 'alert'}>{auth.loading ? 'Chargement de la session…' : 'Session expirée. Reconnecte-toi.'}</p>;
  return <SettingsSession key={auth.user.id} auth={auth} />;
}

function SettingsSession({ auth }: { auth: ReturnType<typeof useAuth> }) {
  const { user, profile, loading: authLoading, refetch } = auth;
  const hydrated = useRef(false);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [activeTab, setActiveTab] = useState('profil');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Profil state
  const [fullName, setFullName] = useState('');

  // Trading state
  const [riskProfile, setRiskProfile] = useState('moderate');
  const [defaultSl, setDefaultSl] = useState(DEFAULT_LOCAL_PREFS.defaultSl);
  const [defaultTp, setDefaultTp] = useState(DEFAULT_LOCAL_PREFS.defaultTp);
  const [maxDailyLoss, setMaxDailyLoss] = useState(5);
  const [autoTrade, setAutoTrade] = useState(false);
  const [shieldActive, setShieldActive] = useState(true);

  // Notifications state (seuls les canaux ont une colonne DB réelle)
  const [notifEmail, setNotifEmail] = useState(true);
  const [notifPush, setNotifPush] = useState(true);
  const [notifSms, setNotifSms] = useState(false);

  // Interface state (local uniquement)
  const [timezone, setTimezone] = useState(DEFAULT_LOCAL_PREFS.timezone);
  const [compactMode, setCompactMode] = useState(DEFAULT_LOCAL_PREFS.compactMode);
  const [animations, setAnimations] = useState(DEFAULT_LOCAL_PREFS.animations);
  const [sounds, setSounds] = useState(DEFAULT_LOCAL_PREFS.sounds);

  // Hydrate depuis le profil réel + prefs locales dès qu'ils sont dispos
  useEffect(() => {
    if (!profile || !user || hydrated.current) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      hydrated.current = true;
      if (profile) {
        setFullName(profile.full_name ?? '');
        setRiskProfile(profile.risk_profile ?? 'moderate');
        setMaxDailyLoss(Number(profile.max_loss_daily ?? 5));
        setAutoTrade(Boolean(profile.auto_trade_enabled));
        setShieldActive(Boolean(profile.shield_active));
        setNotifEmail(Boolean(profile.notification_email));
        setNotifPush(Boolean(profile.notification_push));
        setNotifSms(Boolean(profile.notification_sms));
      }
      const local = readLocalPrefs(user.id);
      setDefaultSl(local.defaultSl);
      setDefaultTp(local.defaultTp);
      setTimezone(local.timezone);
      setCompactMode(local.compactMode);
      setAnimations(local.animations);
      setSounds(local.sounds);
    });
    return () => { cancelled = true; };
  }, [profile, user]);

  const handleSave = async () => {
    if (inFlight.current) return;
    if (!user || !profile || authLoading) {
      setSaveError('Tu dois être connecté pour sauvegarder tes paramètres.');
      return;
    }
    if (!['profil', 'notifications', 'interface'].includes(activeTab)) return;
    inFlight.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      if (activeTab !== 'interface') {
        const changes = activeTab === 'profil' ? { full_name: fullName.trim() } : {
          notification_email: notifEmail, notification_push: notifPush, notification_sms: notifSms,
        };
        const { data, error } = await createClient().from('profiles').update(changes).eq('id', user.id).select('id').single();
        if (!mounted.current) return;
        if (error || data?.id !== user.id) {
          setSaveError('Enregistrement non confirmé par le serveur. Tes choix sont conservés.');
          return;
        }
        await refetch();
        if (mounted.current) toast.success(activeTab === 'profil' ? 'Profil enregistré' : 'Préférences de notification enregistrées');
      } else {
        const prefs: LocalPrefs = { defaultSl, defaultTp, timezone, compactMode, animations, sounds };
        localStorage.setItem(`${LOCAL_PREFS_KEY}:${user.id}`, JSON.stringify(prefs));
        toast.success('Préférences mémorisées sur cet appareil');
      }
    } catch {
      if (mounted.current) setSaveError(activeTab === 'interface'
        ? 'Stockage local indisponible. Ces préférences ne sont pas enregistrées ; tes choix restent affichés.'
        : 'Enregistrement ou actualisation non confirmé. Tes choix sont conservés.');
    } finally {
      inFlight.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const renderTabContent = () => {
    switch (activeTab) {
      case 'profil':
        return (
          <ProfilTab
            fullName={fullName}
            setFullName={setFullName}
            email={user?.email ?? ''}
            plan={profile?.plan ?? 'free'}
          />
        );
      case 'trading':
        return (
          <TradingTab
            riskProfile={riskProfile}
            setRiskProfile={setRiskProfile}
            defaultSl={defaultSl}
            setDefaultSl={setDefaultSl}
            defaultTp={defaultTp}
            setDefaultTp={setDefaultTp}
            maxDailyLoss={maxDailyLoss}
            setMaxDailyLoss={setMaxDailyLoss}
            autoTrade={autoTrade}
            setAutoTrade={setAutoTrade}
            shieldActive={shieldActive}
            setShieldActive={setShieldActive}
          />
        );
      case 'notifications':
        return (
          <NotificationsTab
            notifEmail={notifEmail}
            setNotifEmail={setNotifEmail}
            notifPush={notifPush}
            setNotifPush={setNotifPush}
            notifSms={notifSms}
            setNotifSms={setNotifSms}
          />
        );
      case 'interface':
        return (
          <InterfaceTab
            timezone={timezone}
            setTimezone={setTimezone}
            compactMode={compactMode}
            setCompactMode={setCompactMode}
            animations={animations}
            setAnimations={setAnimations}
            sounds={sounds}
            setSounds={setSounds}
          />
        );
      case 'voix':
        return <VoiceSettings />;
      case 'donnees':
        return <DataTab />;
      default:
        return null;
    }
  };

  if (authLoading) {
    return (
      <div className="flex items-center justify-center py-24 text-white/50 gap-2" data-testid="settings-loading">
        <Loader2 className="h-5 w-5 animate-spin" />
        Chargement…
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="settings-page">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-white font-[family-name:var(--font-orbitron)]">Paramètres</h1>
        <p className="text-sm text-white/60 mt-1">Configure ton expérience MIDAS.</p>
      </div>

      {/* Tabs */}
      <div className="overflow-x-auto [&_[role=tablist]]:min-w-max" onKeyDown={(event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
        const index = tabs.indexOf(event.target as HTMLButtonElement);
        if (index < 0) return;
        event.preventDefault();
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
        tabs[next]?.click(); tabs[next]?.focus();
      }}><Tabs tabs={TABS} activeTab={activeTab} onChange={setActiveTab} /></div>

      {/* Tab content */}
      <motion.div
        key={activeTab}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="min-w-0 rounded-2xl border border-white/[0.06] bg-white/[0.03] backdrop-blur-xl p-4 sm:p-6 [&_p]:break-words [&_h3]:break-words [&_fieldset]:min-w-0"
      >
        {activeTab === 'trading' && <p role="status" className="mb-4 text-sm text-amber-200">Les réglages de trading et l’automatisation sont indisponibles dans ce parcours pédagogique.</p>}
        {activeTab === 'interface' && <p className="mb-4 text-sm text-white/70">Thème et langue ont leurs propres commandes. Les autres préférences sont mémorisées sur cet appareil ; leur application aux écrans n’est pas disponible.</p>}
        <fieldset disabled={saving || !profile || activeTab === 'trading'}>{renderTabContent()}</fieldset>

        {saveError && (
          <div
            className="mt-6 flex items-start gap-3 p-4 rounded-xl border border-amber-500/30 bg-amber-500/5"
            data-testid="settings-save-error" role="alert"
          >
            <AlertCircle className="size-5 text-amber-400 flex-shrink-0 mt-0.5" />
            <div className="text-sm text-amber-100/80">{saveError}</div>
          </div>
        )}

        {/* Save button */}
        {activeTab !== 'donnees' && activeTab !== 'voix' && activeTab !== 'trading' && (
          <div className="mt-8 pt-4 border-t border-white/[0.06] flex justify-end">
            <Button
              variant="primary"
              size="md"
              icon={<Save className="h-4 w-4" />}
              loading={saving}
              disabled={!profile}
              onClick={handleSave}
              data-testid="settings-save-button"
            >
              Sauvegarder
            </Button>
          </div>
        )}
      </motion.div>
    </div>
  );
}
