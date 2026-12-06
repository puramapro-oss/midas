# T09 — clients, ONE ID, VAJRA, facturation et sécurité

Mandat utilisateur du 25 octobre 2026. Base intégrée e020582db6a4157cef0d1320df4e2401bcd36199, branche codex/midas-t09-clients-security-20261025, worktree indépendant de même nom.

Écritures uniquement dans ce worktree : correctifs clients/sécurité démontrés après impact, tests isolés, ce dossier de preuves et handoff T01. Aucun fichier partagé de coordination modifié. LOCKS racine et .coord lus : T07 build/cache et T08 OSIRIS history actifs et exclus ; anciens lots T1 et T08 clients libérés/intégrés. Worktree T09 OSIRIS 9438a7e conservé sans écriture. Aucun service, clé, consentement, décision commerciale/juridique, migration partagée, paiement ou ordre réel.

La réception T01 de ce lot reste à confirmer ; la réservation locale ne vaut pas autorisation de déploiement.

## Périmètre final précis

Middleware origine API; portail/checkout Stripe et liaison serveur des profils; notifications API/préférences et composant NotificationBell; exports de métadonnées courtier/consentement; limites de requêtes (validation des réponses seulement); programmation/claim/annulation de suppression; migration ACL/RPC proposée `20261025093000_client_legal_write_boundary.sql`; tests et preuves associés. Aucun fichier des réservations actives T07 diagnostic build/cache ou T08 bridge OSIRIS modifié. Réservation du seul slot lourd pour build/E2E, puis retrait de notre seul détenteur.
