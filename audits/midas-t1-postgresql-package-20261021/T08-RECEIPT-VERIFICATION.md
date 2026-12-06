# Vérification T1 du reçu T08 PostgreSQL 190000

Contrôle documentaire effectué le `2026-10-21T19:30:30Z`, sans exécution de test, SQL, backup, restauration, rejeu Stripe, image, build ou déploiement.

## Artefacts contrôlés

- Handoff : `/Users/matissdornier/purama/.coord/handoffs/FINAL16-20261012/MIDAS-LAST-COORDINATION-20261021/FROM-T08-PG190000-AND-BACKUP-GATE-20261021.md`.
- SHA-256 handoff recalculé : `6678abca5b78e0e2284dd45aa1f5d4e3882eca808f5a54021af7b1bc2afb41d9`.
- Reçu : `/Users/matissdornier/purama/.coord/handoffs/FINAL16-20261012/MIDAS-LAST-COORDINATION-20261021/t08-native-190000-result.json`.
- SHA-256 reçu recalculé : `aa74c0f1e149529f228c4061917bf317e3ab9a96d064fef21a41100d24395317`.
- Sortie brute du harnais : SHA-256 déclaré `ae12585c36103d01edacc178183e1121f9265148d4eeb31003005a48dfa173bb`.
- Harnais T1 : commit `225c61666a147686a3d6ae44593b916ae1630064`, SHA-256 `cb59d216ac76cbdcb6b6b8be8d13a48ea989d33f4bf77eecb9a530d27240c626`.

## Concordance et résultat

- Les cinq empreintes des migrations chargées par le harnais concordent avec le paquet T1, dont `20261020190000` = `539361fb69bd22ac81a8d91a59c3fe61661fda5beaf5ccd014c85e17277fadf1`.
- Runtime : PostgreSQL `15.8`, image `supabase/postgres:15.8.1.085`, ID local `sha256:af083ef64d0408c8f098ee6f5c364a59b26f36fbc0f3a334a62c5c1d57362e9b`, réseau `none`, zéro volume Docker.
- Résultat : `10/10 PASS`, exit `0`, stderr `0` octet.
- Concurrence : 16 préparations donnent 1 insertion et 15 refus stale; 16 écritures cumulatives conservent quantité et frais exactement une fois.
- Crash/WAL : état commité conservé après crash; transaction non commitée annulée; logs confirment 2 récupérations.
- Sécurité : ACL attendues; adoption d'ordre inconnu, chaînes numériques et opération `modify` refusées.
- Teardown : cluster arrêté et retiré, conteneur et staging retirés.
- Exclusions explicites : `140000=false`, `170000=false`, rejeu Stripe `false`, image candidat/rollback `false`; aucune requête fournisseur ni ordre financier.

Verdict T1 : **PASS_NATIVE_190000**. Le blocage SysV local historique est levé par cette preuve indépendante et exacte; il ne doit plus figurer parmi les bloqueurs courants.

## Limite restante

La chaîne fraîche indivisible backup chiffré + copie hors OVH + restauration isolée reste `NOT_RUN/BLOCKED_OFFSITE_DESTINATION`. Aucun ACK PostgreSQL ni ACK FINAL16 n'est accordé. La fenêtre `2026-10-22 02:00–03:00 UTC` reste seulement proposée, sans migration ni déploiement autorisé.
