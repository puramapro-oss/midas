# MIDAS T1 rollback build execution — 2026-10-21

Verdict : **BLOCKED_AFTER_STAGING_BEFORE_BUILD**.

Le préflight frais était PASS à `2026-10-20T23:36:48.769234Z` avec `11 143 118 848` octets disponibles, soit `172 420 183` octets au-dessus du seuil conservateur. Les pins source, les 277 fichiers packages, les huit caches protégés, les images production/candidate et les quatre services ont été vérifiés. Les quatre services étaient `running/healthy`, restart count 0, avec `LIVE_TRADING_ENABLED=false`, `MIDAS_D2_DECISION=A` et `NIYAMA_LIVE_EXECUTION=DENIED`.

Le staging qualifié a ensuite copié 3 388 fichiers source et 277 fichiers packages dans le release exact `5cad23907f92c1321b2aedb5781a5c4fb79f830f`. Il n'a changé aucun service. Le manifest généré pèse `504 169` octets et porte le SHA-256 `1d22b5b4810dee7c977c46355e27049467896ac21b482aa11e46e4a381bff13f`.

À `23:37:25Z`, l'espace disponible après staging était `10 963 079 168` octets, soit `7 619 497` octets sous le seuil obligatoire `10 970 698 665`. La commande build qualifiée, déjà invoquée, a été interrompue immédiatement sur l'alerte de capacité avec le code 130. Le contrôle à `23:38:04Z` confirme : zéro processus build, aucune image candidate, aucun log/reçu build et `10 963 038 208` octets disponibles. Les quatre services, l'image production et les protections sont inchangés.

Les tests image-à-image PostgreSQL/Stripe et la restauration ledger-aware sont `NOT_RUN`, car aucune image n'existe. Les 52 contrôles natifs source déjà scellés restent PASS historique mais ne qualifient pas une image absente.

Condition de reprise : récupérer ou ajouter au moins `7 660 457` octets utilisables par rapport au snapshot final, puis rejouer intégralement le préflight frais. Le release est désormais présent : `stage-release.py` refusera correctement un second staging ; toute reprise doit donc employer un chemin borné qui vérifie le manifest existant sans le recréer. Aucun nettoyage n'est autorisé par ce reçu.
