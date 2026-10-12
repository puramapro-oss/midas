# MIDAS T2 — parcours API

Base 9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded. 157 fichiers route; 195 handlers exportés. Snapshot source local non committé, pas une recette intégrée.

Les lignes de contrôle et filtres user/paper ainsi que les SHA256 figurent dans inventory.json. SOURCE_ONLY signale une lecture statique : présence de contrôle ne prouve ni toutes les branches ni les RLS. Le middleware autorise le préfixe /api/ : chaque handler reste responsable de son contrôle serveur. NIYAMA_403 est attendu et conservé.

| Parcours | Méthodes:lignes | Frontière | Lignes de contrôle du fichier | Preuve |
|---|---|---|---|---|
| /api/account/delete | POST:25 | SERVER_USER | 30, 69 | LOCAL_DIRECT_HANDLER_SYNTHETIC |
| /api/account/delete | DELETE:64 | SERVER_USER | 30, 69 | LOCAL_DIRECT_HANDLER_SYNTHETIC |
| /api/achievements | GET:5 | SERVER_USER | 8 | SOURCE_ONLY |
| /api/admin/contests | GET:27 | SERVER_ADMIN | 6, 15, 30, 66 | SOURCE_ONLY |
| /api/admin/contests | POST:63 | SERVER_ADMIN | 6, 15, 30, 66 | SOURCE_ONLY |
| /api/admin/financement | GET:39 | SERVER_ADMIN | 5, 28, 45, 78 | SOURCE_ONLY |
| /api/admin/financement | POST:72 | SERVER_ADMIN | 5, 28, 45, 78 | SOURCE_ONLY |
| /api/admin/integrations | GET:7 | SERVER_ADMIN | 4, 14, 16 | SOURCE_ONLY |
| /api/admin/kill-switch | GET:29 | SERVER_ADMIN | 5, 20, 34, 57 | SOURCE_ONLY |
| /api/admin/kill-switch | POST:52 | SERVER_ADMIN | 5, 20, 34, 57 | SOURCE_ONLY |
| /api/admin/monitoring | GET:31 | SERVER_ADMIN | 5, 27, 37 | LOCAL_DIRECT_HANDLER_SYNTHETIC |
| /api/admin/stats | GET:31 | SERVER_ADMIN | 5, 27, 38 | LOCAL_DIRECT_HANDLER_SYNTHETIC |
| /api/admin/users | GET:31 | SERVER_ADMIN | 5, 27, 38 | LOCAL_DIRECT_HANDLER_SYNTHETIC |
| /api/admin/withdrawals | GET:50 | NIYAMA_403 | 6, 38, 40 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/admin/withdrawals | PATCH:89 | NIYAMA_403 | 6, 38, 40 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/agents/run | POST:51 | NIYAMA_403 | 47 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/agents/run | GET:266 | NIYAMA_403 | 47 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/agents/status | GET:13 | NIYAMA_403 | 9 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/ai/speech-to-text | POST:24 | SERVER_USER | 20 | SOURCE_ONLY |
| /api/ai/text-to-speech | POST:67 | SERVER_USER | 52 | SOURCE_ONLY |
| /api/alerts | GET:12 | SERVER_USER | 15, 40, 79, 111 | SOURCE_ONLY |
| /api/alerts | POST:37 | SERVER_USER | 15, 40, 79, 111 | SOURCE_ONLY |
| /api/alerts | DELETE:76 | SERVER_USER | 15, 40, 79, 111 | SOURCE_ONLY |
| /api/alerts | PATCH:108 | SERVER_USER | 15, 40, 79, 111 | SOURCE_ONLY |
| /api/analysis/calendar | GET:124 | NIYAMA_403 | 17 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/analysis/coordinator | POST:30 | NIYAMA_403 | 26 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/analysis/onchain | POST:27 | NIYAMA_403 | 23 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/analysis/sentiment | POST:27 | NIYAMA_403 | 23 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/analysis/technical | POST:29 | NIYAMA_403 | 25 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/auth/callback | GET:4 | OAUTH_CODE_EXCHANGE | — | LOCAL_DIRECT_HANDLER_SYNTHETIC |
| /api/backtest/run | POST:76 | SERVER_USER | 44 | SOURCE_ONLY |
| /api/bot/create | POST:36 | NIYAMA_403 | 32 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/bot/delete | DELETE:26 | NIYAMA_403 | 22 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/bot/toggle | POST:26 | NIYAMA_403 | 22 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/bot/update | PUT:34 | NIYAMA_403 | 30 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/boutique | GET:6 | SERVER_USER | 9, 36 | SOURCE_ONLY |
| /api/boutique | POST:33 | SERVER_USER | 9, 36 | SOURCE_ONLY |
| /api/breathing | GET:6 | SERVER_USER | 9, 41 | SOURCE_ONLY |
| /api/breathing | POST:38 | SERVER_USER | 9, 41 | SOURCE_ONLY |
| /api/ceremonies | GET:5 | SERVER_USER | 8 | SOURCE_ONLY |
| /api/challenges | GET:6 | SERVER_USER | 9, 34 | SOURCE_ONLY |
| /api/challenges | POST:31 | SERVER_USER | 9, 34 | SOURCE_ONLY |
| /api/chat | POST:33 | SERVER_USER | 29 | SOURCE_ONLY |
| /api/collaborative-missions | GET:6 | SERVER_USER | 9, 44 | SOURCE_ONLY |
| /api/collaborative-missions | POST:41 | SERVER_USER | 9, 44 | SOURCE_ONLY |
| /api/collective | GET:26 | SERVER_USER | 13 | SOURCE_ONLY |
| /api/community-goals | GET:5 | SERVER_USER | 8 | SOURCE_ONLY |
| /api/community/buddy | GET:6 | SERVER_USER | 9, 51 | SOURCE_ONLY |
| /api/community/buddy | POST:48 | SERVER_USER | 9, 51 | SOURCE_ONLY |
| /api/community/circles | GET:6 | SERVER_USER | 9, 36 | SOURCE_ONLY |
| /api/community/circles | POST:33 | SERVER_USER | 9, 36 | SOURCE_ONLY |
| /api/community/wall | GET:6 | SERVER_USER | 9, 51 | SOURCE_ONLY |
| /api/community/wall | POST:48 | SERVER_USER | 9, 51 | SOURCE_ONLY |
| /api/connect/account-session | POST:47 | NIYAMA_403 | 35 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/connect/onboard | POST:45 | NIYAMA_403 | 33 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/connect/status | GET:44 | NIYAMA_403 | 32 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/connect/withdraw | POST:88 | NIYAMA_403 | 56 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/contact | POST:14 | PUBLIC | — | SOURCE_ONLY |
| /api/contest | GET:26 | SERVER_USER | 29 | SOURCE_ONLY |
| /api/copy-trading | GET:28 | NIYAMA_403 | 31, 97 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/copy-trading | POST:94 | NIYAMA_403 | 31, 97 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/cron/account-deletion | GET:27 | CRON_BEARER | 35 | SOURCE_ONLY |
| /api/cron/account-deletion | POST:30 | CRON_BEARER | 35 | SOURCE_ONLY |
| /api/cron/analyze-markets | GET:12 | CRON_BEARER | 13 | SOURCE_ONLY |
| /api/cron/check-news | GET:6 | CRON_BEARER | 7 | SOURCE_ONLY |
| /api/cron/check-positions | GET:12 | CRON_BEARER | 13 | SOURCE_ONLY |
| /api/cron/check-whales | GET:5 | CRON_BEARER | 6 | SOURCE_ONLY |
| /api/cron/cleanup-cache | GET:5 | CRON_BEARER | 6 | SOURCE_ONLY |
| /api/cron/contest-monthly | GET:14 | CRON_BEARER | 15 | SOURCE_ONLY |
| /api/cron/contest-weekly | GET:12 | CRON_BEARER | 14 | SOURCE_ONLY |
| /api/cron/daily-report | GET:5 | CRON_BEARER | 6 | SOURCE_ONLY |
| /api/cron/deep-analysis | GET:19 | NIYAMA_403 | 20 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/cron/email-sequence | GET:21 | CRON_BEARER | 22 | SOURCE_ONLY |
| /api/cron/events-sync | GET:13 | CRON_BEARER | 14 | SOURCE_ONLY |
| /api/cron/fiscal-annual-pdf | GET:21 | NIYAMA_403 | 23 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/cron/fiscal-das2 | GET:125 | NIYAMA_403 | 126 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/cron/fiscal-paliers | GET:64 | NIYAMA_403 | 65 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/cron/generate-signals | GET:7 | NIYAMA_403 | 14 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/cron/health-check | GET:156 | CRON_BEARER | 157 | SOURCE_ONLY |
| /api/cron/monitor-crash | GET:8 | CRON_BEARER | 9 | SOURCE_ONLY |
| /api/cron/nightly-learn | GET:17 | CRON_BEARER | 29 | SOURCE_ONLY |
| /api/cron/prime-tranches | GET:20 | NIYAMA_403 | 22 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/cron/ranking-monthly | GET:97 | CRON_BEARER | 98 | SOURCE_ONLY |
| /api/cron/reconciliation | GET:5 | CRON_BEARER | 6 | SOURCE_ONLY |
| /api/cron/reset-counters | GET:4 | CRON_BEARER | 10 | SOURCE_ONLY |
| /api/cron/retention-followup | GET:11 | CRON_BEARER | 12 | SOURCE_ONLY |
| /api/cron/sync-balances | GET:5 | NIYAMA_403 | 6 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/cron/update-fear-greed | GET:6 | CRON_BEARER | 7 | SOURCE_ONLY |
| /api/cron/weekly-backtest | GET:5 | CRON_BEARER | 6 | SOURCE_ONLY |
| /api/cron/weekly-pdf-report | GET:31 | CRON_BEARER | 32 | SOURCE_ONLY |
| /api/cross-promo/click | POST:34 | SERVER_USER | 30 | SOURCE_ONLY |
| /api/cross-promo | GET:13 | SERVER_USER | 16 | SOURCE_ONLY |
| /api/daily-gift | GET:6 | SERVER_USER | 9, 34 | SOURCE_ONLY |
| /api/daily-gift | POST:31 | SERVER_USER | 9, 34 | SOURCE_ONLY |
| /api/earn/opportunities | GET:60 | NIYAMA_403 | — | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/earn/positions | GET:28 | NIYAMA_403 | 31, 90 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/earn/positions | POST:87 | NIYAMA_403 | 31, 90 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/entraide/contacts/[id]/respond | POST:16 | SERVER_USER | 28 | SOURCE_ONLY |
| /api/entraide/contacts | GET:20 | SERVER_USER | 27, 73 | SOURCE_ONLY |
| /api/entraide/contacts | POST:64 | SERVER_USER | 27, 73 | SOURCE_ONLY |
| /api/entraide/matches | GET:9 | SERVER_USER | 16 | SOURCE_ONLY |
| /api/entraide/missions/[id]/actions | POST:23 | SERVER_USER | 35 | SOURCE_ONLY |
| /api/entraide/missions | GET:16 | UNAUTHENTICATED_PRIVATE_IDS_EXPOSURE | 67 | SOURCE_ONLY |
| /api/entraide/missions | POST:58 | SERVICE_CLIENT_GET_USER_REVIEW_REQUIRED | 67 | SOURCE_ONLY |
| /api/entraide/profil | GET:17 | SERVER_USER | 24, 72 | SOURCE_ONLY |
| /api/entraide/profil | PUT:63 | SERVER_USER | 24, 72 | SOURCE_ONLY |
| /api/exchange/balance | GET:28 | NIYAMA_403 | 24 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/exchange/connect | POST:33 | NIYAMA_403 | 29 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/exchange/disconnect | POST:26 | NIYAMA_403 | 22 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/exchange/test | POST:30 | NIYAMA_403 | 26 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/export/report | GET:21 | SERVER_USER | 17 | SOURCE_ONLY |
| /api/export/trades | GET:30 | NIYAMA_403 | 17 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/faq | GET:7 | PUBLIC | — | SOURCE_ONLY |
| /api/faq | PATCH:38 | PUBLIC | — | SOURCE_ONLY |
| /api/feedback | POST:12 | SERVER_USER | 15 | SOURCE_ONLY |
| /api/financer/dossiers | GET:31 | SERVER_USER | 18 | SOURCE_ONLY |
| /api/financer/dossiers | POST:57 | SERVER_USER | 18 | SOURCE_ONLY |
| /api/financer/pdf | POST:30 | SERVER_USER | 18 | SOURCE_ONLY |
| /api/financer | GET:34 | PUBLIC_CATALOG | 21 | SOURCE_ONLY |
| /api/financer | POST:96 | SERVER_USER | 21 | SOURCE_ONLY |
| /api/golden-hour | GET:5 | SERVER_USER | 8 | SOURCE_ONLY |
| /api/gratitude | GET:6 | SERVER_USER | 9, 43 | SOURCE_ONLY |
| /api/gratitude | POST:40 | SERVER_USER | 9, 43 | SOURCE_ONLY |
| /api/internal/stripe-fulfillment | POST:22 | SIGNED_WEBHOOK_AND_INTERNAL_BEARER | 25, 46 | LOCAL_DIRECT_HANDLER_SYNTHETIC |
| /api/kyc | GET:28 | NIYAMA_403 | 31, 67 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/kyc | POST:64 | NIYAMA_403 | 31, 67 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/legal/accept | POST:20 | SERVER_USER | 25 | LOCAL_DIRECT_HANDLER_SYNTHETIC |
| /api/legal/cookie-consent | POST:17 | SERVER_USER_OR_ANON_NO_WRITE | 22 | LOCAL_DIRECT_HANDLER_SYNTHETIC |
| /api/legal/my-data | GET:25 | SERVER_USER | 31 | LOCAL_DIRECT_HANDLER_SYNTHETIC |
| /api/locale | POST:5 | PUBLIC | — | SOURCE_ONLY |
| /api/lottery | GET:5 | SERVER_USER | 8 | SOURCE_ONLY |
| /api/market/candles | GET:16 | PUBLIC | — | SOURCE_ONLY |
| /api/market/pairs | GET:62 | PUBLIC | — | SOURCE_ONLY |
| /api/market/prices | GET:7 | PUBLIC | — | SOURCE_ONLY |
| /api/mentorship | GET:5 | SERVER_USER | 8 | SOURCE_ONLY |
| /api/notifications/email | POST:30 | SERVER_ADMIN | 6, 26, 38 | SOURCE_ONLY |
| /api/notifications/preferences | GET:6 | SERVER_USER | 9, 45 | SOURCE_ONLY |
| /api/notifications/preferences | PATCH:42 | SERVER_USER | 9, 45 | SOURCE_ONLY |
| /api/notifications | GET:27 | SERVER_USER | 30, 62 | SOURCE_ONLY |
| /api/notifications | PATCH:59 | SERVER_USER | 30, 62 | SOURCE_ONLY |
| /api/onboarding/complete | POST:17 | SERVER_USER | 13 | SOURCE_ONLY |
| /api/paper/trades/[id]/close | POST:27 | SERVER_USER | 34 | SOURCE_ONLY |
| /api/paper/trades | GET:33 | SERVER_USER | 36, 93 | SOURCE_ONLY |
| /api/paper/trades | POST:90 | SERVER_USER | 36, 93 | SOURCE_ONLY |
| /api/partner/coach | POST:39 | NIYAMA_403 | 47 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/partner/commissions | GET:10 | NIYAMA_403 | 18 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/partner/payouts | GET:15 | NIYAMA_403 | 23, 61 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/partner/payouts | POST:53 | NIYAMA_403 | 23, 61 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/partner/qr/[code] | GET:4 | NIYAMA_403 | — | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/partner/register | POST:39 | NIYAMA_403 | 47 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/partner/scan | POST:14 | NIYAMA_403 | — | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/partner/stats | GET:10 | NIYAMA_403 | 18 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/phase | GET:6 | PUBLIC | — | SOURCE_ONLY |
| /api/points | GET:6 | SERVER_USER | 9, 43 | SOURCE_ONLY |
| /api/points | POST:40 | SERVER_USER | 9, 43 | SOURCE_ONLY |
| /api/ranking | GET:26 | SERVER_USER | 29 | SOURCE_ONLY |
| /api/referral/reward | POST:32 | NIYAMA_403 | 6, 28, 40 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/referral/stats | GET:28 | NIYAMA_403 | 24 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/referral/track | POST:16 | NIYAMA_403 | 25 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/review-prompt | GET:6 | NIYAMA_403 | 9, 39 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/review-prompt | POST:36 | NIYAMA_403 | 9, 39 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/setup | POST:8 | CRON_BEARER | 17 | SOURCE_ONLY |
| /api/share | GET:6 | SERVER_USER | 9, 52 | SOURCE_ONLY |
| /api/share | POST:49 | SERVER_USER | 9, 52 | SOURCE_ONLY |
| /api/signals/generate | POST:7 | NIYAMA_403 | 9 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/signals | GET:21 | NIYAMA_403 | 17 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/status | GET:5 | PUBLIC | — | SOURCE_ONLY |
| /api/stripe/checkout | POST:60 | NIYAMA_403 | 56 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/stripe/portal | POST:26 | SERVER_USER | 22 | SOURCE_ONLY |
| /api/stripe/retention/annual | POST:5 | NIYAMA_403 | 8 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/stripe/retention/cancel | POST:5 | NIYAMA_403 | 8 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/stripe/retention/discount50 | POST:5 | NIYAMA_403 | 8 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/stripe/retention/eligibility | GET:6 | NIYAMA_403 | 9 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/stripe/retention/palier | POST:5 | NIYAMA_403 | 8 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/stripe/retention/pause | POST:5 | NIYAMA_403 | 8 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/stripe/webhook | POST:22 | SIGNED_WEBHOOK | 41 | LOCAL_DIRECT_HANDLER_SYNTHETIC |
| /api/tax/[year]/pdf | GET:28 | NIYAMA_403 | 40 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/tax/[year] | GET:27 | NIYAMA_403 | 39 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/trade/close | POST:30 | NIYAMA_403 | 26 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/trade/execute | POST:40 | NIYAMA_403 | 36 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/trade/history | GET:29 | NIYAMA_403 | 25 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/trust | GET:26 | SERVER_USER | 13 | SOURCE_ONLY |
| /api/wallet/balance | GET:40 | SERVER_USER | 36 | SOURCE_ONLY |
| /api/wallet/card-waitlist | GET:27 | SERVER_USER | 16, 23, 33, 48 | SOURCE_ONLY |
| /api/wallet/card-waitlist | POST:47 | SERVER_USER | 16, 23, 33, 48 | SOURCE_ONLY |
| /api/wallet/prime | GET:8 | NIYAMA_403 | 21 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/wallet | GET:26 | SERVER_USER | 29 | SOURCE_ONLY |
| /api/wallet/withdraw | POST:44 | NIYAMA_403 | 47 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/wealth/card | GET:35 | NIYAMA_403 | 22 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/wealth/card | POST:74 | NIYAMA_403 | 22 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/wealth/nature | GET:33 | NIYAMA_403 | 20 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/wealth/nature | POST:72 | NIYAMA_403 | 20 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/wealth | GET:28 | NIYAMA_403 | 15 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/wealth/split | POST:35 | NIYAMA_403 | 22 | LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC |
| /api/wrapped | GET:25 | SERVER_USER | 13 | SOURCE_ONLY |
