'use client';

import { Toggle } from '@/components/ui/Toggle';

interface NotificationsTabProps {
  notifEmail: boolean;
  setNotifEmail: (v: boolean) => void;
  notifPush: boolean;
  setNotifPush: (v: boolean) => void;
  notifSms: boolean;
  setNotifSms: (v: boolean) => void;
}

export default function NotificationsTab({
  notifEmail, setNotifEmail,
  notifPush, setNotifPush,
  notifSms, setNotifSms,
}: NotificationsTabProps) {
  return (
    <div className="space-y-6" data-testid="settings-notifications">
      <div>
        <h3 className="text-xs text-white/40 uppercase tracking-wider mb-4">Canaux de notification</h3>
        <div className="space-y-4">
          <Toggle checked={notifEmail} onChange={setNotifEmail} label="Email" description="Recevoir les notifications par email" />
          <Toggle checked={notifPush} onChange={setNotifPush} label="Push" description="Notifications push dans le navigateur" />
          <Toggle checked={notifSms} onChange={setNotifSms} label="SMS" description="Alertes critiques par SMS (Pro uniquement)" />
        </div>
      </div>
    </div>
  );
}
