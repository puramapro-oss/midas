# Rotation coordonnée — JWT_SECRET, ANON_KEY, SERVICE_ROLE_KEY, POSTGRES_PASSWORD

Cette procédure prépare la rotation. Elle ne la lance pas. Elle ne lit aucun coffre et n'affiche aucune valeur. Toute valeur de ce lot déjà exposée, dans un journal ou un artefact, est traitée comme potentiellement compromise : le retour arrière `compromise` reste interdit.

GoTrue signe les jetons `anon` et `service_role` avec `JWT_SECRET`. PostgREST vérifie `PGRST_JWT_SECRET` avec le même secret. Realtime présente `ANON_KEY`. L'application lit `NEXT_PUBLIC_SUPABASE_ANON_KEY` et `SUPABASE_SERVICE_ROLE_KEY`. Le client mobile lit `EXPO_PUBLIC_SUPABASE_ANON_KEY`. Le mot de passe PostgreSQL alimente `PGPASSWORD`, `GOTRUE_DB_DATABASE_URL` (`supabase_auth_admin`), `PGRST_DB_URI` (`authenticator`) et `DB_PASSWORD`.

Les quatre noms Compose et les trois alias applicatifs changent dans le même basculement. ONE et IAO lisent le même jeton anonyme dans la même fenêtre. Aucun chemin de fichier de ces deux systèmes n'est dans CONSUMERS : ce dépôt ne leur invente pas de consommateur. Un secret JWT nouveau avec d'anciens jetons, ou l'inverse, casse l'authentification sans révoquer les sessions. `REALTIME_DB_ENC_KEY`, `SECRET_KEY_BASE` et `DASHBOARD_PASSWORD` ne font pas partie de ce lot.

La carte des fichiers est `CONSUMERS` dans `deploy/ovh/rotation-quatre-cles.mjs`. Le contrôle `deploy/ovh/rotation-quatre-cles.test.mjs` relit ces fichiers.

## Avant le basculement

1. Conserver une copie hors hôte des fichiers d'environnement, mode `600`. Ne pas l'imprimer, ne pas la committer.
2. Générer les quatre nouvelles valeurs dans le coffre seulement. Les jetons `anon` et `service_role` sont signés avec le nouveau `JWT_SECRET`.
3. Marquer la copie comme `scheduled` ou `compromise` avant d'écrire la nouvelle configuration.
4. Prévenir que les builds mobiles déjà publiés gardent l'ancien `EXPO_PUBLIC_SUPABASE_ANON_KEY` jusqu'à une nouvelle livraison. Cette livraison est une validation séparée.

## Compatibilité des applications mobiles

`planMobileCompatibleRotation` prépare la fenêtre. Elle ne lance pas `rotateAll` et n'ajoute pas de second secret.

- Tant que `publishedBuildsRetired` n'est pas confirmé, `JWT_SECRET`, `ANON_KEY` et `SERVICE_ROLE_KEY` restent `HOLD`. `POSTGRES_PASSWORD` peut être planifié seul, côté serveur (`ROTATE_SERVER_ONLY`). Le client `mobile/lib/supabase.ts` a un seul `createClient`, lit `EXPO_PUBLIC_SUPABASE_ANON_KEY`, et `autoRefreshToken: true` ne traverse pas un changement de `JWT_SECRET`.
- Un lot JWT ne devient `READY` que lorsque les builds publiés sont retirés et que le retour arrière prévu restaure les quatre valeurs ensemble (`rollbackSet: all-four`). `launch` reste false. L'exécution reste la procédure `scheduled` ci-dessus.
- `compromise` reste `COMPROMISED_SECRET_ROLLBACK_FORBIDDEN`.
- ONE et IAO restent dans la même fenêtre anonyme. Cette préparation ne charge pas l'image en service `sha256:3adab62a5384b0416c4fa8cbfd1ffafd45925bfb2665f56e22d5077ed6aea085`.

## Basculement

1. Changer le mot de passe des rôles qui consomment `POSTGRES_PASSWORD` dans `deploy/ovh/supabase.production.yaml`, pendant qu'une session d'administration déjà ouverte reste disponible pour le retour arrière planifié.
2. Écrire ensemble `JWT_SECRET`, `ANON_KEY`, `SERVICE_ROLE_KEY`, `POSTGRES_PASSWORD`, puis les alias applicatifs.
3. Redémarrer le stack Supabase, puis l'application. Le changement de `JWT_SECRET` invalide les jetons déjà émis. Vider les sessions applicatives.
4. Contrôler les healthchecks avec le nouveau `ANON_KEY`. Ne pas réutiliser l'ancien jeton comme preuve de santé.

## Retour arrière

- Raison `scheduled`, et le nouveau stack n'a pas passé son healthcheck : restaurer la copie et le mot de passe précédent, puis redémarrer.
- Raison `compromise` : `COMPROMISED_SECRET_ROLLBACK_FORBIDDEN`. Détruire la copie après le healthcheck du nouveau stack. Ne jamais recharger un jeton compromis.

Le banc isolé `createVault` / `rotateAll` / `rollback` utilise uniquement des chaînes synthétiques. Il ne pointe vers aucun fichier `.env` réel.

Cette rotation n'est pas le déploiement OVH et n'est pas l'activation financière. `LIVE_TRADING_ENABLED` reste `false`. L'image en service `purama-midas:6356c2b9478bc730523c72c98f6a9f53a164e825` n'est pas remplacée par cette procédure.
