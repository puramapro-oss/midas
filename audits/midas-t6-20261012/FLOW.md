# T6 — raccordements existants, 2026-10-12

## État après correction locale

**COMMIT=NONE, BUILD=BLOCKED_WORKER_PORT, INTEGRATED=NO, DEPLOYED=NO.** Le créneau T6 a été utilisé puis libéré; le build canonique échoue à l’ouverture du port du worker CSS Turbopack malgré autorisation explicite. Voir `VALIDATION.md` pour les preuves locales et les conditions de reprise.

| Flux présent | Correction et restitution effective |
| --- | --- |
| POST chat → auth → validation → conversation | Lookup propriétaire par id ET user_id avant historique. Conversation étrangère 404, stockage indisponible 503. Garde `MEMORY_CONSENT_UNAVAILABLE` avant profil/quota/persistance/modèle; pré-annulation 499. |
| POST partner/coach → auth → validation | Même garde avant création du client admin. Le chemin personnalisé est explicitement indisponible. Appel direct SMARANA remplacé par la frontière existante claude-client. |
| coordinate → technical/sentiment/onchain/calendar/pattern/risk → agrégation → modèle | `validateDecision` obligatoire; règles M3/SHIELD préservées; garde terminale D2=A hold/prix/taille zéro. Fallback nommé « Claude non disponible ». Aucune permission ni preuve d'exécution déduite du texte. |
| sentiment → six familles de sources → modèle | Nombres bornés, sources invalides exclues, titres/source/URL/date transmis comme données JSON; validation stricte. Zéro source valable = confiance zéro et indisponibilité. Statut modèle `schema_validated_completion_unverified` ou `unavailable_or_not_requested`. |
| buildLiveContext → cache → marché/news/événements | Observations publiques seulement, plus de portefeuille personnel. Date de collecte distincte des dates source; panne explicite. Payload utilisateur, jamais règles système dans le chemin chat dormant. |
| POST agents/run, interdit actuellement par middleware D2=A | Dix choix existants, dédoublonnés dans la requête; tâches/labels alignés; bougies absentes = agents_skipped. Erreur = heartbeat d'erreur, aucun faux signal neutre publié. Mémoire exclue du bus global. |
| memory-agent → memory-history → trades | Compte/mode/paire/stratégie, clôtures depuis 90 jours jusqu'à asOf, tri stable, limite500 + sentinelle et vérification des lignes. Base P&L inconnue refusée. Nombre de clôtures observable; agrégat `RECORDED_PNL_CONTRACT_UNAVAILABLE`, score/confiance zéro, aucune publication personnelle. |

Le helper JSON existant de PR24 a été repris et durci, sans remplacer les protections M1/M3 : objets uniquement, clés obligatoires/exactes, chaînes/listes bornées, nombres finis, sens stop/target, hold entièrement nul, cohérence score/sentiment et ratio calculé/déclaré. Les champs inconnus permission/authorized/executed et les refus sont rejetés. Erreurs sans recopie du texte privé du modèle.

SMARANA reste l'unique frontière modèle; appels éducatifs système sans userId conservés, memoryScope=midas et shareable=false explicites. Aucun userId effacé pour contourner la garde. `streamClaude` indique AI_STREAM_UNAVAILABLE, aucun consommateur local retrouvé. Aucune modification du vendor ou contrat commun.

Les sources restent des données non fiables. Le canari d'instruction étrangère conserve source/URL/date dans le payload sans entrer dans le système. Ce confinement ne prouve pas la résistance d'un modèle réel à toute injection. Dates absentes = null; collectedAt n'est jamais présenté comme date de publication. Observations et interprétations sont nommées; fixtures et mesures de tests sont des simulations. Les adaptateurs T5 qui masquent déjà une panne par une liste vide restent explicitement ambigus (`empty_or_unavailable`, `received_availability_not_attested`).

### Annulation, budget, reprise et délais

- Validation avant émission; timeout local par défaut30s, borne1..60000ms; AbortSignal avant émission/pendant attente; aucun retry automatique. Un timeout local ne prouve pas l'arrêt fournisseur.
- Budget canonique reçu : entiers sûrs, valeurs invalides/épuisées rejetées avant appel. Pas de réservation atomique, plafond de dépense fournisseur ni prix inventé.
- Dispatcher : doublons supprimés dans une requête, pré-annulation sans tâche, résultat abandonné après annulation en cours. Les agents existants peuvent poursuivre leur travail amont faute de contrat d'annulation; pas d'idempotence durable inter-requêtes créée.
- Personnalisation : deux comptes et répétitions refusés sans appel mémoire/modèle ni écriture. Ce comportement ne constitue pas une orchestration de reprise durable.
- Préparation locale, attente adaptateur et restitution locale mesurées séparément. Temps fournisseur exclusif null, navigateur NON TESTÉ. Une latence globale du vendor n'est pas renommée temps fournisseur.

### Limites à maintenir avant toute réactivation

Le vendor n'expose ni consentement/révocation/suppression ni raison de fin/refus ou annulation amont. `completionVerified=false` : JSON tronqué rejeté, mais JSON syntaxiquement complet ou texte non vide ne prouve pas une génération terminale. Aucune purge vendor n'est déduite d'une suppression de compte locale.

T1 doit livrer les contrats vendor; le créneau/lanceur build est livré, mais son worker CSS reste bloqué par un refus système de port. T2 doit revoir identité/RLS et, avant levée de la garde personnalisée, les quotas non atomiques, sauvegardes chat non transactionnelles/erreurs ignorées et compteurs d'historique incomplets encore dormants derrière elle. T3 garde risk/execution et migration pnl_basis; entrées synthétiques historiques du dispatcher inchangées derrière D2=A. T4 doit livrer signature + SHA du helper financier; aucune copie de son WIP ni calcul alternatif. Validation numérique P&L et agrégat ne sont pas annoncés disponibles. T5 doit attester disponibilité/provenance des sources. T8 doit valider le SHA intégré et la restitution navigateur.

IAO/AKASHA/KARTA-KRIYA/VAJRA/SATYA-PRAMANA : aucun raccordement applicatif démontré; aucune seconde implémentation. Aucun trio financier canonique retrouvé/confirmé par T1 : responsabilités non inventées. Les six agents du coordinateur et les dix du dispatcher restent les définitions réellement présentes.

## État initial et preuves avant correction — conservés pour comparaison

Base auditée : `9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded`. Référence publiée PR24 : `e3ae5f817bcd1a5d543f09b7da9691e862fcd42e`. D2=A. Aucun provider, ordre, message externe, DB distante ni clé réelle utilisé. Les références de code ci-dessous sont des observations source; elles ne prouvent pas une exécution fournisseur.

| Entrée / contexte | Agent / décision | Restitution / limites constatées avant correction |
| --- | --- | --- |
| POST `/api/chat`, getUser, profil/quota, conversation/messages Supabase | `buildLiveContext` marché + portefeuille personnel; `askClaudeWithHistory` → `smarana.ask` | Texte enregistré en messages; contexte récupéré élevé au système, erreurs stockage ignorées, mémoire vendor automatique avec userId |
| POST `/api/partner/coach`, getUser, partenaire, messages | `smarana.ask` direct avec statistiques personnelles dans le système | Texte libre; même dépendance consentement/fin de réponse vendor, compteur non atomique |
| `coordinate` (consommateurs analyse/signaux/cron) | technical, sentiment, onchain, calendar, pattern, puis risk SHIELD; agrégation + `askClaudeJSON` | Dernière garde locale D2=A impose hold/prix/taille zéro. Ne constitue ni permission ni exécution. Risk/execution appartiennent T3 |
| `analyzeSentiment` | F&G, NewsAPI, Reddit, YouTube, Trends, free-crypto-news + JSON modèle | Score/interprétation; fallback de source peut masquer une panne; titres perdent URL/date |
| POST `/api/agents/run` (bloqué middleware D2=A) | Dix choix existants : macro, defi, memory, sentiment, onchain, calendar, technical, pattern, risk, execution | Dispatcher/bus globaux; doublons et labels désalignés si bougies absentes; mémoire personnelle ne doit jamais publier sur bus global |
| `analyzeMemory(pair)` | Requête service-role trades 90 jours sur paire seulement | Défaut initial intercompte/intermode; score directionnel de rendement passé, erreur assimilée à historique vide |

## Systèmes nommés et réalité locale

- SMARANA : réellement importé dans claude-client et coach; package vendor 0.1.0. `AskOptions` permet userId, memoryScope (global par défaut), budget (dégradation de tier); pas de signal, résultat terminal, refus structuré, consentement ou révocation. `ask` concatène la mémoire au système, prend le premier bloc de contenu, ignore stop_reason; l'écriture mémoire asynchrone peut échouer silencieusement. Un latencyMs global ne permet pas d'isoler le temps fournisseur.
- IAO / AKASHA / KARTA-KRIYA / VAJRA / SATYA-PRAMANA : aucun raccordement applicatif démontré dans ce périmètre. Les exports du vendor ne prouvent pas leur consommation par MIDAS. Aucune seconde implémentation créée.
- « Trois agents financiers » : aucune définition canonique retrouvée/confirmée par T1; ni les six du coordinateur ni les dix du dispatcher ne définissent arbitrairement ce trio.
- Mémoire rétrospective trades et mémoire conversationnelle SMARANA sont deux raccordements déjà présents, de finalités différentes; aucun nouveau magasin mémoire.

## Contrats acceptés / dépendances

- T1 : types/manifests/vendor et sérialisation installation/index/build. Transfert explicite de chat et tests à T6. Aucun code partagé réécrit par T6.
- T2 : autorisations, revue identité/RLS, consentement/révocation/suppression, quotas atomiques. Cookies consentis ne valent pas consentement mémoire. Suppression de compte locale ne prouve pas la purge vendor.
- T3 : risk/execution et provenance `pnl_basis` nullable gross/net des transactions. Aucune migration distante appliquée.
- T4 : calcul canonique de P&L net selon provenance; historique legacy inconnu refusé, pas de soustraction automatique supplémentaire. T6 attend la fonction et le SHA exacts.
- T5 : contrats disponibilité/provenance/dates de sources. Une collecte datée localement ne doit pas devenir la date de publication d'une source.

## Preuves préalables (pas certification intégrée)

Snapshot immuable et manifeste SHA256 : `/private/tmp/midas-t6-iao-audit-20261012/`. Deux fichiers de tests publiés PR24 (`model-json`, `memory-history`) : Node26, 10/10 PASS, 119ms. Nouvelle reproduction `reproduce-model.mjs` : Node24.21.0, EXIT=0, quatre défauts résiduels observés : unknown permission/executed, bullish négatif, hold avec position, ratio contradictoire silencieusement remplacé. Entrées synthétiques sans réseau. Ces résultats ne sont ni une preuve du code intégré, ni une preuve fournisseur.

GitNexus principal : périmé de 83 commits; askClaudeJSON CRITICAL, deux appelants directs (sentiment/coordinator), sept processus affectés au minimum. Index propre T6 requis avant édition; troncatures éventuelles seront déclarées, jamais assimilées à une couverture exhaustive.

## Plan de validation initial — résultats actuels dans VALIDATION.md

Schémas incomplets/inconnus/contradictoires; refus/réponse vide/partielle; erreurs mémoire; annulation avant émission et après attente; deux comptes/modes; reprise/duplication; source contenant des instructions étrangères. Mocks nommés explicitement. Les limites vendor de cancellation effective, coûts, fin de génération et reprise durable resteront indisponibles tant que le contrat canonique ne les expose pas. Ne pas réémettre automatiquement une requête ambiguë.

Mesures à distinguer : préparation locale, attente de l'adaptateur SMARANA, restitution locale. Temps fournisseur exclusif UNKNOWN si non exposé; temps de réception par le navigateur NON TESTÉ hors créneau T8. Un délai local expiré ne prouve jamais l'annulation chez le fournisseur.
