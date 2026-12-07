# Fenêtre de maintenance — préparation, non exécutée

Cette fiche ne se connecte pas à OVH, ne tourne aucun secret, ne redémarre aucun service, ne mesure pas le RTO de production, ne charge pas d'image et ne supprime aucun répertoire.

Lecture seule déjà faite le 2026-12-07, distincte de cette fiche : conteneur `purama-midas`, image `sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3`, tag `purama-midas:6356c2b9478bc730523c72c98f6a9f53a164e825`, image créée `2026-10-26T17:52:39.450858759Z`, conteneur créé `2026-10-26T18:34:49.397407319Z`, `LIVE_TRADING_ENABLED=false`. Les répertoires `*.rollback-20261206T210858Z` et le spare `20261206T200247Z-spare` sont présents. L'unité `midas-docker-root-resume.service` est `static` / `failed`. Elle ne doit pas être activée.

Le commit fusionné `5d819d48b6c2be45205443b1443a868b354d48e1` n'est pas dans cette image. Aucune image nouvelle n'a été construite. Le disque interne avait 21 Gio libres et 98 % d'occupation le 2026-12-07. Le `Dockerfile` exige le jeton anonyme en secret de build. `docker build` ne reproduit pas la config `4e45305d`. Le workflow OCI recharge l'archive déjà qualifiée `sha256:3fafd370a91dae8c1613f507df8b32293d13eeeb25c804f41b62035bb3e20e2e`. Il n'est pas relancé.

## Ce qu'une même horloge peut couvrir

Deux opérations peuvent partager une annonce d'interruption. Chacune garde son autorisation, son effet et son retour arrière. Elles ne se remplacent pas.

1. Rotation des quatre secrets, selon `deploy/ovh/ROTATION-QUATRE-CLES.md`. Noms : `JWT_SECRET`, `ANON_KEY`, `SERVICE_ROLE_KEY`, `POSTGRES_PASSWORD`. Alias : `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`. ONE et IAO lisent le même jeton anonyme. Un JWT nouveau avec d'anciens jetons casse l'authentification. Les sessions MIDAS, ONE et IAO deviennent invalides. `mobile/lib/supabase.ts` construit un seul client avec `EXPO_PUBLIC_SUPABASE_ANON_KEY` et `autoRefreshToken: true`. Un binaire déjà publié garde l'ancien jeton et ne peut pas se rafraîchir après le changement de `JWT_SECRET`. Il reste incompatible jusqu'à une nouvelle livraison signée avec le nouveau secret. Le retour arrière planifié restaure les anciens binaires. Un binaire publié après la rotation meurt si ce retour arrière est exécuté. Il n'y a pas de double secret dans le code. L'image n'est pas remplacée. `LIVE_TRADING_ENABLED` reste `false`.
2. Mesure du RPO de transaction et du RTO de production, selon `deploy/ovh/ROLLBACK-PRODUCTION-PREP.md`. Le banc isolé `20261205T220346Z` (restore_rc 0, 24421 lignes, 4,941 s puis 2,020 s) n'est pas cette mesure. `transaction_rpo` et `production_rto` restent `NOT_MEASURED`. Mesurer le service réel l'arrête. `satya` reste false tant que cette mesure n'est pas faite sur le service réel.

Ordre si les deux sont ouvertes dans la même annonce : geler les écritures, noter l'heure du dernier commit conservé sans l'imprimer, exécuter la rotation, puis mesurer le redémarrage réel seulement si son healthcheck de rotation a déjà réussi. Un échec de rotation restaure l'ancienne copie des quatre valeurs et des trois alias ensemble, puis redémarre. Ce n'est pas un rechargement `compromise`. La mesure RTO ne change pas les secrets et ne supprime pas les répertoires de rollback.

## Hors de cette fenêtre

- Suppression de `/var/lib/docker.rollback-20261206T210858Z` et `/var/lib/containerd.rollback-20261206T210858Z`. Le script `deploy/ovh/docker-root-space-release.sh` n'est pas lancé, ni en `plan`, ni en `release`. Les 21 blobs d'image, 95 735 258 octets, ont déjà correspondu entre la destination, le spare et le rollback containerd. Cela qualifie le contenu de l'image, pas une restauration de service et pas l'état inscriptible depuis le démarrage. Une fois `rm -rf` exécuté, ce retour arrière n'existe plus.
- Remplacement de l'image. Déploiement OVH selon `deploy/ovh/OVH-DEPLOY-PREP.md`, seulement après un artefact exact nouveau, distinct de l'image du 26 octobre 2026.
- Activation financière. `financialAuthority` reste false. Aucun ordre. La page officielle du 7 décembre 2026 publie une commission de trading `NO FEE`. Le BTC/USD du reçu correspond à la table publiée, long `-0.06164%` et short `0.01370%`. L'overnight EURUSD observé `-0.00411` n'est pas le frais admin EUR publié `0.01111%`. Le spread reste un instantané. La conversion `0.7%` / `0.5%` n'a pas été mesurée sur le compte. La permission de trade reste `NOT_TESTED`.

## Retour arrière par autorisation

- Rotation planifiée, healthcheck échoué : restaurer la copie précédente des quatre secrets et des trois alias, redémarrer le stack d'auth puis l'application. Ne pas réutiliser l'ancien jeton comme preuve de santé du nouveau stack.
- Rotation pour compromission : `COMPROMISED_SECRET_ROLLBACK_FORBIDDEN`. Ne pas recharger un jeton compromis.
- Mesure RTO : rester sur le tag relu `purama-midas:6356c2b9478bc730523c72c98f6a9f53a164e825`. Pas de `docker rmi`, pas de `prune`, pas de suppression de sauvegarde. Le healthcheck doit passer avant d'oublier le tag précédent.
- Suppression des répertoires rollback : pas de retour arrière après `rm -rf`. Ne pas la combiner avec la mesure RTO.
