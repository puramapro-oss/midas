'use client';

import { useEffect, useState } from 'react';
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
  { id: 'donnees', label: 'Donnees', icon: <Database className="h-4 w-4" /> },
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

function readLocalPrefs(): LocalPrefs {
  try {
    const raw = localStorage.getItem(LOCAL_PREFS_KEY);
    if (!raw) return DEFAULT_LOCAL_PREFS;
    return { ...DEFAULT_LOCAL_PREFS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_LOCAL_PREFS;
  }
}

export default function SettingsPage() {
  const { user, profile, loading: authLoading, refetch } = useAuth();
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
    queueMicrotask(() => {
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
      const local = readLocalPrefs();
      setDefaultSl(local.defaultSl);
      setDefaultTp(local.defaultTp);
      setTimezone(local.timezone);
      setCompactMode(local.compactMode);
      setAnimations(local.animations);
      setSounds(local.sounds);
    });
  }, [profile]);

  const handleSave = async () => {
    if (!user) {
      setSaveError('Tu dois être connecté pour sauvegarder tes paramètres.');
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from('profiles')
        .update({
          full_name: fullName,
          risk_profile: riskProfile,
          max_loss_daily: maxDailyLoss,
          auto_trade_enabled: autoTrade,
          shield_active: shieldActive,
          notification_email: notifEmail,
          notification_push: notifPush,
          notification_sms: notifSms,
        })
        .eq('id', user.id);

      if (error) {
        setSaveError(error.message);
        return;
      }

      try {
        const prefs: LocalPrefs = { defaultSl, defaultTp, timezone, compactMode, animations, sounds };
        localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(prefs));
      } catch {
        // stockage refusé (navigation privée) — les réglages DB sont déjà sauvegardés, pas bloquant
      }

      await refetch();
      toast.success('Paramètres sauvegardés');
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Erreur de connexion');
    } finally {
      setSaving(false);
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
        <p className="text-sm text-white/40 mt-1">Configure ton expérience MIDAS.</p>
      </div>

      {/* Tabs */}
      <Tabs tabs={TABS} activeTab={activeTab} onChange={setActiveTab} />

      {/* Tab content */}
      <motion.div
        key={activeTab}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="rounded-2xl border border-white/[0.06] bg-white/[0.03] backdrop-blur-xl p-6"
      >
        {renderTabContent()}

        {saveError && (
          <div
            className="mt-6 flex items-start gap-3 p-4 rounded-xl border border-amber-500/30 bg-amber-500/5"
            data-testid="settings-save-error"
          >
            <AlertCircle className="size-5 text-amber-400 flex-shrink-0 mt-0.5" />
            <div className="text-sm text-amber-100/80">{saveError}</div>
          </div>
        )}

        {/* Save button */}
        {activeTab !== 'donnees' && activeTab !== 'voix' && (
          <div className="mt-8 pt-4 border-t border-white/[0.06] flex justify-end">
            <Button
              variant="primary"
              size="md"
              icon={<Save className="h-4 w-4" />}
              loading={saving}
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
