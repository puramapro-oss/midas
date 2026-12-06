import type { Profile } from '@/types/database';
const scenario = new URLSearchParams(location.search).get('scenario');
// Synthetic visual fixture only, never an authenticated user or a server permission.
export const profile: Profile = {
  id: 'synthetic-t7', email: 'camille@example.test',
  full_name: scenario === 'long' ? 'Camille TrèsLongNomDeFamilleSansEspacePourVérifierLeDébordement' : 'Camille',
  avatar_url: null, role: 'user', plan: 'pro', billing_period: null,
  credits: 0, daily_questions_used: 0, daily_questions_limit: 0, daily_questions_reset_at: null,
  referral_code: null, referred_by: null, wallet_balance: 0, tier: 'bronze',
  stripe_customer_id: null, stripe_subscription_id: null, subscription_status: null,
  onboarding_completed: true, tutorial_completed: true, xp_total: 0, level: 1, streak_days: 0,
  theme: 'dark', notification_email: false, notification_push: false, notification_sms: false,
  login_count: 0, total_messages_sent: 0, total_tokens_used: 0, daily_trades_used: 0,
  daily_trades_reset_at: null, risk_profile: 'moderate',
  max_loss_daily: 0, max_loss_weekly: 0, max_loss_monthly: 0,
  daily_loss_accumulated: 0, weekly_loss_accumulated: 0, monthly_loss_accumulated: 0,
  auto_trade_enabled: false, interface_mode: 'simple', display_currency: 'USD',
  shield_active: true, plan_expires_at: null, metadata: { synthetic: true },
  created_at: '2026-10-12T00:00:00.000Z', updated_at: '2026-10-12T00:00:00.000Z',
};
export const useAuth = () => ({user:scenario==='expired'?null:{id:profile.id,email:'camille@example.test'},profile,loading:false,refetch:async()=>{}});
