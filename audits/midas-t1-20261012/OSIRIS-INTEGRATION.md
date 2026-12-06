# MIDAS-OSIRIS-01 — raccordement OSIRIS / God’s Eye View

## MIDAS-OSIRIS-3D-01 — bâtiments, 13 octobre 2026 (Europe/Paris)

**EXIGENCES CONSIGNÉES; CODE=NON; TESTÉ=NON; INTÉGRÉ=NON; DÉPLOYÉ=NON; BLOQUÉ_SOURCE_OWNER.** La reconstruction déjà prévue selon le mandat utilisateur doit être retrouvée et complétée chez OSIRIS, pas recréée. Ni les spécifications originales, ni le moteur/globe, ni un modèle autorisé n'ont été retrouvés dans les périmètres ci-dessous. Ce constat borné ne signifie pas que le projet n'existe pas.

### Reprise et auteur unique

T1 canonique reste seul auteur du suivi, session `01a12d4c-8f63-73f1-b72a-9a102d1aa82f`, worktree `/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012`, branche `codex/midas-t1-integration-20261012`, base `e509bdbd91a6421a5fe85d56e14ef2fbec1c541b`, produit inchangé `7cd76ee00b0c8bac36b9ac4848794d048717affd`. Autorisés : ce dossier, BATON.md, task_plan.md, registre d'affectations et boîte T1. Exclusions : moteur/importeurs/globe OSIRIS, applications étrangères, WIP producteurs, secrets, données non autorisées, achats et déploiements. Affectation d'implémentation **NON PRÊTE**, propriétaire OSIRIS **UNKNOWN**; aucune seconde équipe ni second moteur.

Contrôle 12 octobre à22:15UTC : 2 185 comparaisons d'identité sans écart avec le relevé e509bdb (intrants produit/HEAD, dépendances et états T2–T8), pas des tests runtime. T3 conserve63chemins WIP, T6 conserve76chemins indexés. Handoffs inchangés : T7 `74e2e4d` conserve explicitement le créneau4717, listener PID43225 vérifié; T8 `512c198` déjà intégré dans f6da3a2. Les correctifs T7 `8773973` sont déjà dans7cd76ee. Aucune réimportation ni libération déduite du silence. POLICY_OK,43GiB libres; le disque n'est pas le blocage actuel. MIDAS Auth A/B, WebKit/RSC et gates runtime restent prioritaires et ouverts.

### Existant recherché, limites explicites

- LOCKS racine confirme T1 MIDAS; FINAL16 T03 a repris KARTA/SMARANA le13octobre et T02 garde son lot sécurité. Aucun handoff nominatif OSIRIS/3D retrouvé, aucun fichier étranger transféré.
- Recherche ciblée de `OSIRIS`, `God’s Eye`, `Cesium`, `3D Tiles`, `IFCLoader`, `web-ifc`, photogrammétrie, LiDAR et reconstruction3D dans173dossiers `src`/`docs`/`specs` et packages des applications canoniques PURAMA, hors secrets/dépendances/artefacts/worktrees : seul résultat, `purusha/docs/briefs/PURUSHA-BRIEF.md:411`, une spécification de globe d'impact social. Ce n'est ni du code OSIRIS ni une reconstruction de bâtiments. Aucun emprunt à PURUSHA.
- Recherche dans157documents/inventaires racine : seule mention OSIRIS, exclusion d'attribution dans `FINAL16_20261012_INDEX.json`. Inventaire des noms de fichiers dans PURAMA/purama-worktrees/Downloads et recherche des briefs accessibles : aucun dossier/spec/moteur 3D OSIRIS identifié. `Downloads/PURAMA_16_TERMINAUX_2026-10-12.txt:422` exige propriétaire et frontière autonome prouvés; `PURAMA_8_BRIEFS_FABLE5.txt:367` interdit de réécrire le connecteur. Les mentions LiDAR du brief robot/armure sont des candidats matériels, pas une implémentation bâtiment. Corpus sans rapport non retenu.
- GitNexus T1, contexte/index e509bdb et identité schema4 courants : recherche des concepts3D renvoie le suivi et des résultats MIDAS génériques, aucun parcours bâtiment identifié. Vérifications de source ci-dessus nécessaires; graphe global partiel, aucune preuve d'absence exhaustive. `public/globe.svg` reste une icône, pas un globe exploitable.

### Capacités à rapprocher des spécifications originales — toutes NON VÉRIFIÉES

| Fonction demandée | Critère pour compléter l'existant après handoff |
|---|---|
| Recherche/sélection | Réutiliser recherche et identifiant canonique bâtiment; lever les homonymies/adresses ambiguës, montrer source et emprise. Conserver sélection/révision/date entre globe, détails et repli2D; ignorer une réponse tardive après changement de sélection. Pas d'association silencieuse au bâtiment voisin. |
| Photoréaliste / filaire / piétonne | Réutiliser les modes du moteur livré; afficher modes réellement disponibles et leurs données. Une apparence photoréaliste ne prouve ni observation ni précision. Navigation piétonne sans inventer accès, étages ou intérieur; retour2D et clavier/tactile utilisables. |
| BIM/IFC, photogrammétrie, LiDAR, géographie | Inventorier les importeurs/version du producteur avant tout ajout. Droits de lecture/traitement/affichage/cache/export et périmètre extérieur/intérieur vérifiés; provenance, empreinte/version/date et transformations conservées. Unités, axes, références horizontale/verticale et précision explicites; ambiguïté = import à résoudre ou refus, pas valeur par défaut cachée. Fichiers malformés/surdimensionnés et références externes non autorisées refusés avec limites de ressources. |
| Mesures et précision | Lier chaque mesure à géométrie, version, unité, référentiel, méthode/calibration et incertitude. Précision inconnue visible; pas de décimales trompeuses ni garantie de mesure légale. Distinguer erreur de reconstruction, précision source et approximation du niveau de détail; ne pas changer silencieusement la mesure selon le zoom. |
| Comparaison de dates / annotations | Dates d'acquisition et de publication/révision séparées, géométries recalées selon le contrat existant. Un changement de couverture, précision ou traitement n'est pas automatiquement une modification du bâtiment. Annotation liée à bâtiment/géométrie/révision/date/auteur autorisé; ne pas déplacer sans avertissement une annotation après révision. |
| Intérieurs | Refuser si données ou permission spécifiques absentes/expirées/révoquées. Pas d'intérieur généré, plan, matériau, occupant ou usage déduit de la façade; aucun accès privé implicite. Montrer « données intérieures indisponibles » sans fuite par aperçu, export, cache ou résultat tardif. |
| Vérité des données | Marquage permanent par objet/couche : **géométrie observée / reconstruction / hypothèse**; source, fraîcheur, couverture, méthode/incertitude et licence accessibles. Une texture, un scénario ou une interpolation ne devient pas une observation. Zones manquantes explicitement absentes, aucun remplissage présenté comme réel. |
| Progressif / niveaux de détail | Réutiliser chargeur/LOD/cache du moteur existant, budgets mémoire/GPU/réseau et annulations bornés, libération des ressources après changement de bâtiment ou démontage. Priorité à l'emprise visible; état incomplet lisible. Révocation/quotas/coupure/reprise/déduplication conformes aux contrats déjà exigés; cache ne rajeunit pas les données. Mobile et repli2D gardent provenance/permissions/sélection, sans télécharger tout le modèle. |

OSIRIS garde modèles, rendu et autonomie. MIDAS consomme uniquement les indicateurs pertinents explicitement autorisés par le contrat livré, jamais plans intérieurs ni données d'occupants par défaut. Source absente/périmée/interdite = contexte indisponible visible; aucune dépendance du démarrage, des agents existants ou du moteur de risque. Aucun effet sur prix, solde, admission, limites ou reçus paper. D1=C/D2=A/D4=A/NIYAMA et Polymarket analyse/simulation seulement restent inchangés.

### Recette à exécuter sur le moteur réel — aucun résultat revendiqué

Jeux d'essai autorisés/versionnés avec mesures de référence indépendantes, couverture et incertitude documentées; seuils fixés avec le contrat existant avant mesure. Pas de seuil numérique arbitraire ou de fixture inventée présentée comme relevé réel.

| Groupe | Cas et preuves attendus |
|---|---|
| Géolocalisation / dimensions | Bâtiments voisins/homonymes, coordonnées/axes/unités/référentiels contradictoires ou absents, décalage connu, géométrie partielle; erreur position/dimension avec distribution, unités, référence et abstentions. Pas de zéro erreur quand référence absente. |
| Dates / géométrie / imports | Révision, différences de couverture/LOD, jeux incomplets, fichier corrompu/trop volumineux, dépendance externe refusée; classifications observé/reconstruit/hypothèse et annotations cohérentes à l'écran et dans l'export. |
| Permissions / intérieur | Utilisateurs A/B, autorisation extérieure sans intérieur, expiration/révocation pendant import/chargement/retry, cache/export/URL directe; refus côté serveur et aucune géométrie intérieure restituée sans droit. |
| Résilience | Coupure,401/403/429/5xx, quota, reprise hors ordre/doublon/révision, horloge future et données périmées; requêtes bornées, trous visibles, aucune réponse de sélection ou permission précédente appliquée. |
| Performance / modes | Même SHA/dataset/matériel/cache : premier rendu utile, latences p50/p95/p99, frames longues, pic et résidu mémoire/GPU, octets et erreurs; répétition recherche→sélection→modes→changement→démontage. Chrome, iPhone14/WebKit et repli2D, n et budget publiés; aucune fluidité déduite d'une capture ou d'un test source. |
| MIDAS indépendant | OSIRIS absent, lent, révoqué, périmé ou payload hostile : parcours et trading simulé sur mêmes fixtures inchangés; build/PG/permissions/navigateurs sur SHA final unique, sans ordre réel. |

### Blocages et actions exactes

1. **Source/propriétaire OSIRIS — utilisateur ou propriétaire à identifier** : donner chemin/dépôt accessible, SHA, spécifications 3D déjà acceptées et handoff indiquant moteur/globe/importeurs/contrats existants, fichiers transférables et verrous. T1 peut alors rapprocher chaque ligne de code; aucune affectation produit prête aujourd'hui.
2. **Données — propriétaire des relevés** : fournir emplacements/versions/licences et permissions explicites des modèles/relevés extérieurs et, séparément, intérieurs, avec référentiels, dates, précision et références de mesure. Aucun secret à publier dans les rapports.
3. **Priorité MIDAS — T7 puis T1/T8** : sélectionner la fenêtre Safari locale déjà demandée par T7 (« MIDAS T7 — recette synthétique », `http://127.0.0.1:4717/?page=form&scenario=confirmed&w=390`); T7 termine et libère explicitement le créneau. T1 garde Auth réel local A/B et WebKit/RSC; T8 garde la recette indépendante. Dettes locales encore ouvertes, pas impossibilités fournisseur.

Passation et SHA documentaire exact publiés dans T1.md aux sessions existantes; publication ne vaut ni ACK ni validation. Aucun code/importeur/mesure/performance 3D livré par ce jalon; les huit deltas ChatGPT originaux et la provenance des quatre packages restent ouverts dans le bilan MIDAS.

## MIDAS-OSIRIS-OBS-01 — observation et trafic autorisés, 12 octobre 2026

**CONÇU_PARTIELLEMENT; CODE=NON; TESTÉ=NON; INTÉGRÉ=NON; DÉPLOYÉ=NON; BLOQUÉ_SOURCE_OWNER.** Ce complément ajoute des critères au raccordement existant, sans implémenter un autre OSIRIS. Aucun connecteur, flux vidéo, collecte, scan, installation ou achat. Les correctifs/validations MIDAS en cours restent prioritaires; les capacités ci-dessous ne sont pas disponibles ni prouvées par ce document.

### Propriété et continuité vérifiées

Responsable unique du suivi : **T1 canonique**, session01a12d4c-8f63-73f1-b72a-9a102d1aa82f, `/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012`, branche `codex/midas-t1-integration-20261012`, basef7ce1d68310642fd21002113b9192b224d4de0f0, produit7cd76ee00b0c8bac36b9ac4848794d048717affd. Fichiers autorisés : ce rapport, BATON/task_plan, registre d'affectations et boîte T1. Aucune attribution prête sur un producteur, un globe ou un contrat étranger; fichiers transversaux MIDAS restent T1. Les huit missions sont conservées, pas de second chef ni session T7/T8 rouverte.

Recontrôle21:09UTC : HEAD/branche/status/diffs/index/handoffs T2–T8 identiques au relevéf7ce1d6. T3 conserve63chemins WIP et T6 conserve76chemins indexés. T7 HEAD74e2e4d garde explicitement4717, listener PID43225 vérifié; aucune nouvelle livraison ni libération. T8 reste512c198, déjà intégréf6da3a2. Le lot T7 produit8773973 et son suivi74e2e4d sont déjà reçus dans7cd76ee; ne pas les réimporter. La priorité Auth A/B et gates runtime reste ouverte, pas remplacée par cet ajout.

Recherche complémentaire en lecture seule, **pas preuve d'absence universelle** :

- Trois inventaires de racines (`/Users/matissdornier/purama`, `/Users/matissdornier/purama-worktrees`, `/Users/matissdornier`) ne donnent aucun dossier nommé OSIRIS/PRAMANA/VAJRA/radar/traffic. Recherche des termes OSIRIS/God's Eye, SATYA/PRAMANA, weather-radar, vehicle-count, traffic-camera dans `HEAD:src`/`HEAD:sql` des52worktrees MIDAS :50accessibles, zéro correspondance; `/private/tmp/r2_midas_e2e_p11` non lisible comme dépôt et `/private/tmp/r5_midas_daily_perf_fix` absent. Les sources courantes AKASHA/PURAMA-AI/packages consultées ne fournissent pas de pipeline nommé; les mentions SATYA des packages sont documentaires. Aucun fichier secret lu.
- SATYA existe à `/Users/matissdornier/purama/satya`, HEAD00c19d9636a57e43bf41259902ab5f5584a34520. WIP package.json/package-lock.json/task_plan et non-suivis conservés. `src/lib/analysis-types.ts` décrit l'analyse de contenu; `src/app/api/ai/analyze/route.ts` transmet un texte/une URL dans un prompt puis stocke une analyse. La présence de `video` dans son schéma **ne prouve ni décodage vidéo, ni comptage, ni vitesse calibrée, ni chaîne de preuves OSIRIS**. Pas de passeport SATYA/PRAMANA retrouvé dans le MIDAS actuel; un souvenir historique n'est pas un contrat importable. Aucun appel SATYA effectué, aucune performance/permission de ce service certifiée.
- LOCKS confirme le coordinateur MIDAS existant. FINAL16 T03 a livré le lot AKASHA chat2af30ba, mais sa réservation KARTA/SMARANA reste maintenue; T02 conserve ses chantiers sécurité. Les constats VAJRA non formalisé de leurs handoffs restent des dépendances, pas une permission de créer ce service. Aucun auteur nouveau attribué à AKASHA/SATYA/VAJRA.
- GitNexus T1 explicite `midas-t1-20261012`, indexf7ce1d6/identité schema4 courants : recherche observation/traffic sans parcours produit; recherche preuves renvoie des éléments génériques. Vérification par les sources ci-dessus, sans conclure à l'exhaustivité du graphe ni réindexer les dépôts tiers.

### Réemploi et frontière de consommation

OSIRIS reste propriétaire de l'observation et de son globe autonome; AKASHA de la recherche existante; VAJRA de l'autorisation existante; SATYA/PRAMANA des preuves selon leur **contrat à recevoir**, sans nouveau registre parallèle. Un score d'analyse de contenu ou une empreinte ne prouve pas à lui seul l'exactitude d'un comptage ni le droit de réutiliser une vidéo. Ne pas détourner le stockage d'analyses SATYA ni créer une seconde mémoire, identité, permission ou orchestration.

MIDAS ne reçoit que les agrégats pertinents autorisés : zone/segment non individuel, intervalle, comptage par catégorie, congestion et éventuellement vitesse estimée avec unité/calibration/incertitude, accompagnés de provenance et qualité. Aucun flux brut, plaque, visage, identifiant de véhicule, trajectoire individuelle ou identifiant persistant inter-caméras transmis à MIDAS. La sélection/agrégation doit aussi empêcher la ré-identification par faible effectif ou recoupement. Réutiliser les composants MIDAS registry/transport/quota et agents déjà décrits ci-dessous **après** mapping accepté du vrai contrat; leurs interfaces ne sont pas supposées compatibles aujourd'hui.

Absence/coupure/révocation OSIRIS : contexte explicitement indisponible, MIDAS démarre et son trading simulé fonctionne sans lui. Aucun effet sur admission, risque, prix, solde, limites, atomicité ou reçus paper; D1=C/D2=A/D4=A/NIYAMA et Polymarket analyse/simulation seulement. Ne pas relier ces signaux au moteur de risque.

### Sources et fiche de qualification obligatoire

| Famille demandée | Périmètre admissible après vérification | État actuel |
|---|---|---|
| Radar météorologique | Observation météo ouverte ou sous licence explicitement réutilisable; conserver résolution spatiale/temporelle, unité, couverture et traitement; prévision séparée. Aucun radar policier/militaire. | Aucun producteur ni droit validé. |
| Circulation publique | Comptages, vitesses/congestion agrégées et événements publics réutilisables; segment/sens, intervalle et méthode connus. Public ne signifie pas autorisé à redistribuer. | Aucun flux validé. |
| Capteurs | Inventaire et habilitation explicites par capteur/zone/période/finalité, révocables; santé/calibration et limites documentées. | Inventaire/habilitations non reçus. |
| Vidéos | Enregistrements/flux explicitement autorisés pour l'analyse et les essais; minimisation à la source, zones exclues, durée de conservation et suppression définies. Aucun accès déduit d'une URL publique. | Vidéo/calibration/vérité terrain non reçues. |

Pour chaque source, avant toute requête : identifiant/version/propriétaire; référence vérifiable des droits d'accès **et** de traitement/réutilisation/cache/affichage/export; licence/attribution et échéance; couverture géographique/temporelle et trous; temps d'observation/publication/révision/réception UTC; dernière réussite et seuil de fraîcheur justifié; résolution, précision/incertitude et taux de couverture; quotas/fenêtres/concurrence; coût/unité/devise/plafond et conditions tarifaires datées; politique de rétention et référence de permission/révocation. Valeur absente = inconnue, jamais gratuite, zéro erreur ou illimitée. Aucun achat, changement de clé ou accès nouveau.

Autorisation inconnue/expirée/retirée : refuser collecte, nouvelle analyse, reprise, export et résultat tardif; appliquer aux caches/résultats existants le retrait/rétention prévu par le contrat, sans conservation illicite au nom de l'audit. Tracer la décision minimale autorisée par SATYA/PRAMANA existant. Réévaluer côté serveur avant job différé, accès et export; isolation utilisateurs/organisations. Aucun contournement, système policier/militaire/privé sans habilitation, surveillance de personnes, reconnaissance faciale, lecture de plaques, biométrie, audio ou données compromises.

### Vidéo : mesure bornée, pas suivi de personnes

Limiter le traitement aux véhicules, catégories et agrégats de congestion. Si nécessaire pour éviter un double comptage, identifiants techniques éphémères dans une seule séquence/caméra, non exportés et détruits selon la rétention autorisée; jamais ré-identification ou suivi entre caméras. Le protocole doit éviter de collecter/persister les informations personnelles inutiles; masquer les zones/personnes/plaques chez le producteur autorisé avant tout transfert hors de son périmètre. Masquage aval ne légitime pas un accès brut non autorisé.

Vitesse toujours **estimation**, jamais mesure certifiée par défaut : calibration versionnée du plan de chaussée, échelle/distance de référence, zone de validité, horodatage réel des images et incertitude. Évaluer distorsion/perspective, frames perdues, horloge variable, occlusion et changement de caméra; rejeter la vitesse hors zone/calibration ou quand la qualité est insuffisante. Pas de conversion pixel→km/h par constante arbitraire, de vitesse déduite du seul FPS annoncé, ni d'imputation silencieuse. Les détails algorithmiques restent à réconcilier avec le producteur existant, pas une nouvelle implémentation proposée.

Affichage et exports portent un type distinct **observation / estimation / simulation**, méthode/version et provenance. Comptage issu d'un modèle et vitesse estimée ne deviennent pas une vérité terrain; scénario ne devient pas historique observé. Zéro véhicule observé avec couverture valable se distingue de caméra coupée/zone masquée/détection incertaine. Congestion : définition et seuils du contrat visibles, état inconnu si données insuffisantes.

### Continuité, rendu et limites de ressources

Reprise par identifiant source/événement/segment/intervalle/révision selon le contrat canonique, pas par identité individuelle. Dédupliquer les reprises sans effacer corrections/retraits légitimes; conserver lignée des republications pour éviter le double comptage multi-sources. Curseur révoqué, trou, hors ordre, redémarrage, changement de calibration et horloge future traités explicitement. Timeout/annulation, backoff borné, Retry-After, quotas et files bornées; aucune tempête de retry ni remplacement silencieux par un autre producteur. Un replay/cache ne rajeunit pas l'observation.

Réutiliser rendu progressif du globe et repli2D existants : couches indépendantes, état périmé/partiel/interdit visible, légende/provenance/licence et détails accessibles sur mobile, travail hors écran suspendu et traitements obsolètes annulés. Pas de trafic brut/vidéo téléchargé par MIDAS pour afficher un agrégat. Les budgets CPU/RAM/GPU/réseau/latence et fréquence des mises à jour doivent être fixés avant comparaison; aucun objectif ni mesure inventé tant que plateforme et producteur ne sont pas livrés.

### Matrice d'acceptation — tout NON EXÉCUTÉ

Tests uniquement sur sources et jeux autorisés/versionnés; vérité terrain annotée indépendamment avec ambiguïtés revues. Séparer réglage/calibration et jeu inédit par séquence/temps/site pour éviter la fuite entre frames voisines. Figer seuils d'acceptation et taille minimale avant essai; publier résultats par jour/nuit/météo/densité/occlusion/catégorie et les abstentions, sans cacher les sous-groupes en échec.

| Contrôle | Preuve à produire sur le SHA exact |
|---|---|
| Comptage/catégories/congestion | Vérité terrain et protocole d'appariement; faux positifs/négatifs, précision/rappel, erreur absolue et biais de comptage par fenêtre/classe, confusion catégories et couverture. Pas de pourcentage trompeur quand référence=0. |
| Vitesse calibrée | Référence indépendante autorisée, unité et incertitude; MAE/biais/quantiles d'erreur, taille/couverture et abstentions. Calibration invalide/caméra déplacée/horloge ou frames manquantes doivent invalider l'estimation, pas produire zéro. |
| Droits et protection des personnes | Absence/expiration/révocation avant requête, pendant traitement/retry et avant export; refus vérifiable, données minimales, aucun identifiant inter-caméras, aucun log sensible; A/B/UI/API/SQL/export cloisonnés. |
| Coupures/quota/reprise | 401/403/429/5xx/timeout, coupure réelle du banc autorisé puis reprise, duplications/hors ordre/corrections/retraits et redémarrage : appels bornés, compte stable, trous visibles, pas de double traitement. |
| Fraîcheur/provenance | Observation/cache périmés, publication tardive, horloge future, couverture partielle, licence/méthode absentes : statut explicite, aucune confusion observation/estimation/simulation ni âge remis à zéro. |
| Performance/rendu | Baseline et candidat mêmes données/calibration/SHA, n/cache/matériel/charge; latence ingestion→indicateur/rendu p50/p95/p99, débit/pertes/files, CPU/RAM/GPU/réseau et consommation énergétique si mesurable; reprise, interactions, mobile et repli2D. Coût estimé séparé du coût réellement observé. |
| Non-régression MIDAS | Producteur absent, lent, périmé, révoqué et payload malveillant : démarrage/parcours autorisés et résultats paper identiques sur fixtures identiques; aucune influence sur risque/argent ni action réelle. Build, PG et navigateurs sérialisés, preuves d'un SHA unique. |

### Dépendances, responsables et passage à l'implémentation

1. **Priorité T7/T1/T8** : l'utilisateur sélectionne Safari « MIDAS T7 — recette synthétique », `http://127.0.0.1:4717/?page=form&scenario=confirmed&w=390`; T7 termine sa revue et libère explicitement le créneau. T1 termine Auth réel local A/B et diagnostic WebKit/RSC; T8 garde la recette indépendante du SHA remis. Ces dernières tâches sont des dettes locales, pas des blocages fournisseur impossibles.
2. **Responsable OSIRIS/contrats ou utilisateur** : fournir chemin accessible, SHA, emplacement du globe et sortie observation existante, handoff nominatif avec fichiers transférables et contrats AKASHA/VAJRA/SATYA/PRAMANA. Si composant manquant : nommer la dépendance et le responsable, ne pas en bâtir un autre. T1 ne choisit pas un propriétaire producteur à partir d'un verrou ancien ou du silence.
3. **Responsable sources/essais** : fournir inventaire des sources/capteurs/vidéos autorisés, versions/licences/périmètres/révocation, calibration et vérité terrain indépendante. Pas de clé privée à transmettre à ce dossier. T1 peut ensuite préparer l'évaluation avec l'owner, sans achat ni collecte implicite.

Après priorité MIDAS et réception des contrats : T1 réconcilie les seuls manques, attribue chaque fichier une fois, publie base/SHA/dépendances/tests/handoff; T7/T8 conservent leurs rôles. Aujourd'hui seule l'affectation **documentaire T1** est prête. Le commit et les contrôles d'identité sont remis dans T1.md; aucun résultat observation, précision, permission runtime, performance ou intégration n'est revendiqué. Huit deltas ChatGPT d'origine et provenance immuable des quatre packages restent suivis dans le bilan général.

## MIDAS-SPIDERFOOT-01 — examen préalable, 12 octobre 2026

**CONÇU_PARTIELLEMENT, CODE=NON, TESTÉ=NON, INTÉGRÉ=NON, DÉPLOYÉ=NON.** Étude et exigences seulement; aucun SpiderFoot installé/lancé, aucun scan, aucune collecte métier ni appel à une API de renseignement. Les consultations externes portent seulement sur les sources techniques officielles. Priorité absolue aux corrections/validations MIDAS déjà engagées : produit7cd76ee, données A/B préparées mais Auth réel et gates runtime encore ouverts. T7 conserve le créneau4717, sans nouvelle libération observée; aucun lourd concurrent ni session T7/T8 rouverte.

### Propriété et recherche de doublons

T1 canonique (`01a12d4c-8f63-73f1-b72a-9a102d1aa82f`) est le **seul responsable de cette étude et du futur contrat consommateur MIDAS**, dans `/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012`, branche `codex/midas-t1-integration-20261012`, base7cd76ee00b0c8bac36b9ac4848794d048717affd. Périmètre présent : ce dossier, BATON/task_plan, registre d'affectations et boîte T1. Aucun droit d'écriture acquis sur AKASHA, PURAMA-AI, OSIRIS, VAJRA, ni sur les sources des autres rôles. L'affectation d'implémentation reste **NON PRÊTE**, dépendante du contrat et d'un transfert nominatif.

Preuves locales actuelles, portée volontairement bornée :

- LOCKS racine et handoffs canoniques T2–T8 recontrôlés; aucun lot nouveau depuis7cd76ee. T3 conserve63chemins WIP et T6 conserve76chemins indexés; T7 HEAD74e2e4d propre mais banc actif/réservé, T8 HEAD512c198 propre. Pas de propriétaire SpiderFoot identifié dans les missions consultées, ce qui ne vaut pas libération d'un producteur.
- AKASHA existe : `/Users/matissdornier/purama/akasha-ai`, main2af30ba8d6ecc05f1fd3e58125a05b79937c774e. WIP actuel conservé (configuration/manifests, Stripe, tsbuildinfo et non-suivis). Recherche littérale `spiderfoot|osiris|god.?s.?eye|vajra` : zéro correspondance dans les sources HEAD des **32worktrees AKASHA enregistrés**, chemins `src`, `supabase/functions`, `packages`, hors .env; zéro dans les sources courantes AKASHA/PURAMA-AI/packages consultées, hors dépendances/worktrees imbriqués/secrets. Cela ne prouve pas l'absence sur une autre machine ou dans un module nommé autrement.
- Le helper AKASHA `src/lib/insee/verify.ts` est déjà présent pour la vérification SIRET; ne pas recréer ce service ni le copier. Présence source seulement, pas preuve de disponibilité ou de droits fournisseur actuels. FINAL16 T03 conserve AKASHA et ses missions KARTA/SMARANA; aucune réaffectation de fichiers.
- Les passations `/Users/matissdornier/purama/.coord/handoffs/FINAL16-20261012/T02/CONTRATS_ONEID_NIYAMA.md` (§1) et `TICKETS_LOT2.md` (§A/D) décrivent VAJRA/AKHANDA **non formalisé**, sans code retrouvé dans leur recherche; T02 n'a rien implémenté. Ce sont des constats bornés de propriétaire, pas une autorisation de bâtir un second socle. Source et responsable VAJRA exécutables restent UNKNOWN.
- Aucun nouveau dépôt/contrat/globe OSIRIS retrouvé; les limites de la recherche précédente ci-dessous demeurent. Le registre GitNexus complet138entrées n'identifie pas de dépôt nommé OSIRIS/VAJRA/SpiderFoot. Requêtes explicites AKASHA et PURAMA-AI : résultats génériques, indices19/51commits en retard; graphe racine incompatible moteur (storage43/42). Pas de réindexation étrangère ni d'exhaustivité revendiquée. La skill d'exploration impose ici de distinguer orientation du graphe et preuve source actuelle.

### Évaluation de SpiderFoot et sources candidates

Constats sur le code officiel consulté, pas sur une installation locale. Les liens `master` ne sont pas une version immuable validée : il faudra figer commit, dépendances, modules et licence avant tout essai. Aucune version n'est installée ou approuvée par cette étude.

- SpiderFoot OSS expose des modules corrélés par événements et des exports; ses capacités couvrent aussi des personnes et des données compromises. Sa licence logiciel MIT **ne donne aucun droit sur les données de ses fournisseurs**. Aucun choix « tout » ou profil global passif ne satisfait à lui seul notre périmètre. [Dépôt officiel](https://github.com/smicallef/spiderfoot), [licence](https://raw.githubusercontent.com/smicallef/spiderfoot/master/LICENSE).
- La CLI distingue modules explicites et filtres de sortie; filtrer l'affichage ne prouve pas que la collecte interdite n'a pas eu lieu. Exiger une liste positive de modules, événements, champs et destinations réseau, vérifiée avec leurs dépendances/pivots **avant collecte**, puis contrôle avant logs/persistance/export. Pas d'auto-activation de modules, de mode silencieux masquant les erreurs, ni de présomption d'API HX disponible dans OSS. [CLI officielle](https://raw.githubusercontent.com/smicallef/spiderfoot/master/sf.py).
- L'événement porte un temps de création et son identifiant dépend notamment du temps et de l'aléatoire; ce n'est donc ni l'heure d'observation métier ni une clé stable entre scans. La confiance initiale100 n'est pas une probabilité calibrée de bonne association. [Modèle officiel des événements](https://raw.githubusercontent.com/smicallef/spiderfoot/master/spiderfoot/event.py).
- GLEIF est un **candidat pour l'identité d'une personne morale**, pas une preuve de risque fournisseur. Les conditions officielles indiquent des données LEI/LE-RD sous CC0, accès par le service proposé et sans contournement; disponibilité/actualité non garanties. Ces conditions ne dispensent ni du filtrage de personnes/entrepreneurs individuels ni de vérifier quotas et champs autorisés. [Conditions GLEIF](https://www.gleif.org/en/meta/lei-data-terms-of-use), [API officielle](https://www.gleif.org/en/lei-data/gleif-api).
- Le module GLEIF accepte un nom ou LEI, recherche des correspondances et peut publier plusieurs LEI, des adresses et une réponse brute. **Non approuvé tel quel** : aucune correspondance de nom promue en identité, aucune réponse brute/adresse personnelle à ingérer. Le 429 est traité comme échec, pas comme preuve de quota orchestré conforme à notre contrat. [Module officiel](https://raw.githubusercontent.com/smicallef/spiderfoot/master/modules/sfp_gleif.py).

Autres candidats, **NON AUTORISÉS/TESTÉS à ce stade** : registres d'entreprises, communiqués fournisseurs, avis de sécurité éditeurs et métadonnées DNS/certificats de domaines propres. Vérifier séparément l'accès automatisé, la réutilisation, le cache/réaffichage/historique et la rétention de chaque source; données publiques ne signifie pas libre réutilisation. Ne pas télécharger de jeu métier pour les qualifier. Si un composant AKASHA/OSIRIS/VAJRA collecte déjà la même observation autorisée, consommer sa sortie et sa provenance, pas SpiderFoot en doublon. Aucune source nouvelle obligatoire pour les parcours MIDAS.

### Contrat à raccorder aux composants existants, sans API inventée

Ne fixer endpoints, tables ou protocole qu'après réception du producteur canonique. Les points MIDAS déjà présents sont `src/lib/integrations/registry.ts` (configuration distincte de disponibilité), `src/lib/data/api-manager.ts` (source explicite et quota; son nom legacy fetchWithFallback n'autorise pas une substitution), `src/lib/data/read-transport.ts`, et les agents/coordinateur existants. Leur présence n'atteste pas qu'ils acceptent ce nouveau contexte. Le contrat actuel `CoordinatorInput` n'a pas d'entrée SpiderFoot : ne pas forcer les observations dans une décision exécutable ni réutiliser le score de risque SpiderFoot comme score financier. T5/T6 restent les origines des contrats intégrés; T1 est seul auteur conditionnel des manques transférés dans l'assemblage, pas de modification à ce jalon.

Exigences de mapping, à adapter au contrat reçu plutôt que créer un second modèle central :

1. **Périmètre avant réseau** : liste validée de personnes morales (identifiant de registre + juridiction), relations fournisseur déclarées et domaines propres avec preuve de contrôle, responsable, date et périmètre exact. Aucun nom de personne, téléphone, courriel, pseudonyme, profil social individuel, donnée privée, fuite/mot de passe/identifiant compromis. Pas de scan actif, login, scraping derrière authentification, pivot sur IP partagée/CDN/SAN/filiale/homonyme ou nouvel hôte découvert sans nouvelle autorisation. Exclure à la source les réponses susceptibles d'inclure les données interdites; un rejet aval ne justifie pas leur collecte.
2. **Droits et provenance** : référence de politique source approuvée/versionnée, preuve d'accès et de réutilisation, champs permis, licence/attribution/rétention, source originale et lien sûr, module/commit, transformateurs et lignée. Ne conserver que le minimum autorisé; pas de payload brut ou log sensible « pour debug ». Politiques expirées/inconnues : collecte bloquée. Les consultations transmises à un tiers doivent elles-mêmes être autorisées.
3. **Temps et qualité** : observation, publication/révision, collecte et dernière vérification séparées en UTC; absent=inconnu. Conserver couverture, incertitudes, validité et motif de fraîcheur propre à la source. Ni relecture du cache ni reconnexion ne rajeunit l'observation. Statuts distincts non configuré/interdit/quota/périmé/partiel/disponible; zéro résultat n'est pas synonyme de source en panne ou d'entreprise sans risque.
4. **Association** : rattachement exact par identifiant et juridiction; un nom, certificat ou IP seuls produisent au mieux un candidat non confirmé. Homonymes, changement de dénomination/fusion, domaine abandonné ou hébergement partagé doivent rester ambigus jusqu'à preuve et revue tracée. Possibilité de contester, détacher, corriger/rétracter et propager la correction. Pas d'accusation ou note défavorable automatique fondée sur une association incertaine; absence d'indice n'est pas un score nul de risque.
5. **Déduplication** : clé stable issue de source originale/identifiant de fait/entité canonique/révision; id de scan gardé pour l'audit, pas pour l'identité métier. Répétitions après reconnexion idempotentes; conserver changements légitimes et rétractions, traiter hors ordre, distinguer sources indépendantes et republications d'une même origine. Pas de multiplication de confiance par syndication. Contrôle de collisions et de cloisonnement client.
6. **Quotas et erreurs** : utiliser le quota/transport existants après vérification du contrat réel, budgets par fournisseur et périmètre, concurrence bornée, timeout/annulation, respect de Retry-After, backoff borné et arrêt sur refus/quota/autorisation retirée. Aucun contournement par changement de clé, proxy ou fournisseur. Annuler les réponses obsolètes; reprendre par curseur/révision seulement si garanti, sinon annoncer un trou. Erreurs et budget visible, pas de faux succès.
7. **Permissions et consommation** : identité côté serveur et autorisations existantes pour lecture/revue/export, isolation A/B/RLS; réévaluation avant job différé. Traiter textes/URLs comme données non fiables, pas instructions d'agent; aucune URL arbitraire suivie automatiquement, aucune permission issue du contenu. Pas de deuxième mémoire, agent ou ordonnanceur. MIDAS reçoit uniquement le contexte pertinent autorisé; absence/panne ne modifie ni démarrage ni prix, admission, risque, quotas, solde, atomicité ou reçu du paper. Polymarket analyse/simulation uniquement.

### Tests d'acceptation prévus — tous NON EXÉCUTÉS

| Cas | Preuve attendue sur le même SHA intégré |
|---|---|
| Cible/champ/module non autorisé, personne ou donnée compromise | Refus avant requête; aucun log/stockage/export interdit, aucun pivot automatique. |
| Autorisation/licence manquante, expirée ou retirée | Collecte/job/reprise refusés; contexte indisponible explicite, sans casser MIDAS. |
| Homonymes, LEI distincts, IP/CDN/SAN partagés, domaine réattribué | Aucune association automatique erronée; revue et correction propagées, incertitude conservée. |
| Replay, doublons, republication, révision, hors ordre et correction | Identité stable, aucune double alerte/confiance; révisions/retraits conservés; A/B isolés. |
| 401/403/429 avec Retry-After, 5xx, timeout, coupure/reconnexion | Appels/retries bornés, quotas non contournés, erreurs distinctes du vide, trou de couverture visible. |
| Données périmées/futures, horloge/temps manquants | Aucune fraîcheur inventée; cache daté et couverture/incertitudes visibles. |
| Payload malveillant, lien interne/redirection, client non autorisé | Ni instruction exécutée, ni SSRF, ni élévation de permission; UI/API/SQL/export A/B cohérents. |
| SpiderFoot absent/actif autorisé/en panne | Sur fixtures paper identiques : mêmes droits/risques/prix/solde/quotas/reçus; aucune action financière réelle. |
| Charge et rendu desktop/mobile | Même dataset/version/licence/SHA, n/matériel/cache et erreurs enregistrés; p50/p95/p99, mémoire/CPU/réseau et rendu progressif mesurés, budget fixé avant test. Aucun benchmark de globe déduit d'une landing. |

### Conditions de reprise et résultats de ce jalon

1. T7/utilisateur : sélectionner la fenêtre locale « MIDAS T7 — recette synthétique » déjà demandée; T7 termine visuel/clavier et publie la libération explicite4717. T1 garde ensuite Auth réel local A/B et diagnostic WebKit/RSC T8-11; T8 garde la recette indépendante build/PG/navigateurs/permissions/perf. Ce travail local n'est pas présenté comme une impossibilité fournisseur.
2. Propriétaire OSIRIS/VAJRA ou utilisateur : fournir chemin/dépôt accessible, SHA et handoff nominatif avec sorties existantes, autorisations et fichiers transférables. Responsable producteur encore UNKNOWN; T1 n'en invente pas un. Le raccordement et la version SpiderFoot ne seront choisis qu'après cette réception et la priorité MIDAS clôturée.
3. Propriétaire métier/sources : fournir inventaire des entreprises/fournisseurs, preuve des domaines propres et politiques d'accès/réutilisation/champs/quota/rétention; aucun scan autorisé par une simple mention de marque. Pour les prévisions, conserver le prérequis dataset inédit horodaté/licencié et protocole apparié déjà décrit ci-dessous.

Contrôles livrables : revue de sources et vérification documentaire/identité produit, pas tests SpiderFoot. Le SHA documentaire et les vérifications post-commit sont publiés dans la boîte T1; les suites MIDAS légères restent attachées à7cd76ee et à leurs intrants, sans réexécution inutile ni transfert fictif de gates lourdes. Huit deltas ChatGPT originaux et provenance immuable des quatre packages restent ouverts dans le rapport général. Aucun changement de D1=C/D2=A/D4=A/NIYAMA, aucun secret, déploiement ou ordre réel.

## Exigences complémentaires et recherche actualisée — réception QA512c198

État courant : **BLOQUÉ_SOURCE_ET_DONNÉES**, pas un raccordement livré. La recherche ciblée de cette reprise dans les racines accessibles, les52 worktrees enregistrés MIDAS, les branches et la coordination ne fournit toujours pas le dépôt autonome/globe/contrat/handoff OSIRIS. La mention « Alias OSIRIS non attribué » reste une simple exclusion de mandat. L'ancien chemin `/Users/matissdornier/reprise` et le worktree `/private/tmp/r5_midas_daily_perf_fix` ne sont pas accessibles ici ; aucune conclusion universelle d'absence. La recette T8 de27b9e5a ne fournit ni la source OSIRIS ni une validation de ses couches.

Propriété : T1 garde le suivi et le futur complément consommateur MIDAS, conditionné au contrat livré ; le responsable OSIRIS est UNKNOWN, aucune propriété de son moteur/globe supposée. T7 garde sa revue visuelle en cours ; T5 reste la source des contrats de données existants, T6 celle des agents déjà intégrés. Pas de second propriétaire sur leurs fichiers ni d'architecture parallèle. Demande de localisation source/SHA/handoff et dataset inédit autorisé publiée et adressée à l'utilisateur ; rien reçu à ce jalon.

Compléments convenus, **critères à vérifier après livraison**, pas capacités revendiquées :

- Rendu progressif : réutiliser le globe/rendu2D OSIRIS ; afficher séparément les couches prêtes/en chargement/en erreur avec leur couverture et provenance, conserver les interactions utilisables. Annuler les traitements obsolètes, borner les files et arrêter le travail hors écran. Aucune attente OSIRIS dans le démarrage ou le moteur de risque MIDAS.
- Reconnexion : utiliser les identités/cursors/revisions du contrat existant pour reprendre après coupure, signaler le trou éventuel, rejeter les réponses tardives d'une ancienne sélection. Retries bornés et `Retry-After` documenté, aucune tempête réseau ; absence de contrat de reprise = état inconnu visible, pas reprise inventée.
- Déduplication : définir la clé à partir de l'identité canonique source/événement/version, pas seulement latitude/longitude ou heure arrondie. Préserver les révisions légitimes et les observations de producteurs distincts ; tester doublons, hors ordre et replay après reconnexion. Ne pas fusionner un scénario et une observation.
- Fraîcheur/provenance : temps observé/émis/reçu, horlogeUTC, source et transformation, couverture/licence et incertitude par couche. Montrer le dernier succès et le statut dégradé sans maquiller le cache en direct ; seuils conformes au contrat, jamais arbitraires.
- Performances : même jeu, taille/couches/étendue/version et SHA pour baseline et candidat ; mesurer premier contexte visible, chargements progressifs, interaction, reconnect, frames longues, mémoire/CPU et réseau, desktop et mobile/repli2D. Rapporter distributions et échecs avec n, matériel, cache et charge. Les latences landing T8 ne mesurent pas le globe.

### Prévisions : réemploi et comparaison hors échantillon

Point d'entrée existant : `src/lib/ai/coordinator.ts`, agents techniques/sentiment/onchain/calendrier/pattern/risque ; contrats d'observation dans `src/lib/agents/types.ts`. Aucun contrat OSIRIS ni résultat probabiliste de prévision n'a été reçu. D2=A reste applicable : aucun conseil exécutable, changement de permissions ou activation d'agent interdit sous couvert de benchmark. Aucun nouvel orchestrateur, mémoire ou agent concurrent.

Avant implémentation, réconcilier les entrées/sorties réellement admises par ces agents. Préparer deux traitements hors ligne identiques (mêmes versions, paramètres et données de base), seuls les signaux OSIRIS autorisés variant. Geler les fenêtres d'apprentissage/réglage avant le jeu inédit ; chaque entrée doit avoir été réellement disponible au temps de décision, en distinguant observation et publication/révision. Séparer les événements corrélés et les horizons, conserver les trous et un bras sans signal. Pas de sélection après observation du résultat.

Rapporter taille/couverture/abstentions, résultats appariés avec/sans signaux, dispersion/incertitude et coûts/latence. Choisir les métriques selon le contrat de sortie accepté ; si des probabilités sont effectivement livrées, vérifier calibration et score probabiliste approprié, sans transformer un score d'agent en probabilité à l'aveugle. Aucun gain ni rentabilité revendiqué sans données/protocole et sorties auditables. Le seul CSV retrouvé `audits/midas-t4-20261012/synthetic-trades.csv` contient120trades synthétiques : **ce n'est pas un jeu inédit admissible**.

**Polymarket : analyse et simulation uniquement.** Réutiliser uniquement une source de données autorisée et les agents existants après contrat. Aucun wallet, dépôt, signature, position/ordre réel, nouvelle clé ou stratégie exécutante. Aucun connecteur ni accèsPolymarket retrouvé n'est supposé exister. MIDAS ne dépend pas de ces signaux pour autoriser/refuser une exécution paper ; aucune altération de l'autorité de risque.

Déblocage externe exact : fournir (1) chemin/dépôt accessible du véritable OSIRIS + SHA et handoff du responsable identifiant globe/contrat/périmètre transférable ; (2) emplacement/version/licence d'un jeu inédit horodaté autorisé, avec dates de disponibilité et cibles/horizons du protocole existant. Puis T1 complète les seuls manques, T7 reçoit le rendu et T8 le SHA exact pour la matrice ci-dessous. Sans ces sources, **aucun code ni résultat expérimental ne peut être honnêtement livré**.

## Actualisation de clôture — 12 octobre 2026 après libération disque

**OSIRIS reste BLOCKED_SOURCE_OWNER.** La nouvelle reprise ne fournit toujours ni dépôt/source autonome, globe, SHA, contrat ni handoff propriétaire accessible. Les recherches ci-dessous ont été recontrôlées dans la reprise; le résultat négatif reste borné aux périmètres consultables, jamais une absence universelle. Aucun composant de remplacement ni clé/dépendance obligatoire ajouté.

Le disque n'est plus un blocage (24GiB disponibles). Build MIDAS PASS, PostgreSQL paper14/quota14/daily-report1 PASS, E2E Chromium/WebKit498PASS/492SKIP/0FAIL, performances loopback mesurées : [CLOTURE-LOCALE.md](CLOTURE-LOCALE.md). **Aucun de ces PASS ne valide les six couches, leurs licences/provenance, le globe mobile/repli2D ou la non-régression avec OSIRIS raccordé.** Ces cases restent ouvertes faute de source; seul le suivi est livré. L'intervention indispensable reste le chemin/dépôt accessible + SHA/contrat/globe + handoff du responsable.

Les mentions de disque12GiB et de gates lourdes non exécutées ci-dessous sont le cliché historique du jalon documentaire `d2d81db...`; elles ne décrivent plus l'état de validation MIDAS courant.

## État et périmètre

Exigence utilisateur du 12 octobre 2026, ajoutée au suivi T1 existant. **BLOCKED_SOURCE_OWNER**, pas d'intégration terminée.

- Coordinateur/auteur du suivi : T1 canonique, session `01a12d4c-8f63-73f1-b72a-9a102d1aa82f`.
- Worktree : `/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012`.
- Branche : `codex/midas-t1-integration-20261012`; SHA produit de départ : `8870071c069a57211b8e37abf1721fff715f4822`, worktree propre avant ce jalon.
- Git-dir : `/Users/matissdornier/purama/midas/.git/worktrees/midas-t1-integration-20261012`; git-common-dir : `/Users/matissdornier/purama/midas/.git`.
- Fichiers autorisés pour ce delta : `BATON.md`, `task_plan.md`, le présent dossier; publication dans le registre et la boîte T1 existants. Aucun fichier produit ni worktree/index producteur modifié.
- Source, branche, SHA, responsable, API et globe OSIRIS : **UNKNOWN**. Une mention ou un verrou absent ne transfère pas la propriété. Aucun second chef/agent OSIRIS créé.
- Préserver D1=C, D2=A, D4=A et NIYAMA; observation/éducation uniquement, aucun signal prescriptif, ordre réel, paiement ou activation fournisseur.

## Recherche actuelle et limites

Contrôle démarrage racine : `bash scripts/policy-check.sh` → `POLICY_OK`. Espace courant : `df -h /System/Volumes/Data` → 12GiB libres, 99%; index lourd/build/navigateurs/PG suspendus selon politique, aucun nettoyage ni arrêt tiers.

1. Recherche insensible à la casse `osiris|god.?s.?eye` dans `LOCKS.md`, `.coord/LOCKS.md` et les handoffs Markdown de `.coord/handoffs` : aucun résultat avant ajout de cette exigence. Les propriétaires T1–T8 restent ceux du registre canonique; aucun responsable OSIRIS identifié.
2. `git worktree list --porcelain` du dépôt MIDAS : 52 enregistrements, **50 worktrees Git consultables**. Les deux exceptions sont `/private/tmp/r2_midas_e2e_p11` (répertoire présent mais Git inaccessible) et `/private/tmp/r5_midas_daily_perf_fix` (absent); aucune suppression/prune.
3. Dans ces 50 worktrees, `git grep -ilEI 'osiris|god.?s.?eye'` sur les fichiers suivis Markdown/TS/TSX/JS/MJS/JSON (hors package-lock) : aucun résultat. Recherche additionnelle `rg --no-ignore --hidden -il` dans les huit worktrees T1–T8 sur Markdown/TS/TSX/JS/MJS/CJS/JSON, y compris non suivis/ignorés, hors node_modules/.git/.next/.gitnexus/.env*/package-lock : aucun résultat. Cela ne prouve pas une absence sur une autre machine ou dans un dépôt non accessible.
4. Branches locales/distantes connues MIDAS filtrées par `*osiris*`, `*OSIRIS*`, `*globe*`, `*eye*` : aucun résultat. Inventaires des répertoires usuels et dossiers de coordination consultés : aucun chemin canonique trouvé.
5. Recherche dans les sources suivies du dépôt PURAMA : **une mention** dans `/Users/matissdornier/purama/FINAL16_20261012_INDEX.json:31`, « Alias OSIRIS non attribué », au sein de l'exclusion MIDAS du mandat FINAL16. Ni contrat, ni source, ni transfert. Ce suivi étranger n'a pas été modifié.
6. Recherche des dépôts dans les installations GitHub accessibles, requêtes `osiris` et `God Eye` avec inclusion demandée des archives : tableaux de résultats vides; l'outil indique `archive_filter_applied=false`. Aucun clone distant arbitraire, aucune preuve d'absence exhaustive sur GitHub.
7. GitNexus `list_repos` puis `query` sur `midas-t1-20261012`, recherche `OSIRIS God Eye globe aviation satellite maritime weather scenario` : résultats génériques MIDAS, aucun raccordement identifié. Index base `9cf7b1d...`, trois commits de retard et couverture partielle connue; **pas une preuve d'exhaustivité**. Aucun symbole produit édité; `detect_changes` requis avant commit documentaire.
8. Inventaire ciblé des chemins suivis : `public/globe.svg` est une icône statique 16×16, pas le globe OSIRIS. `src/lib/integrations/registry.ts` contient les intégrations MIDAS et distingue configuration/sonde; aucune entrée OSIRIS. Ne pas ajouter un faux statut configuré/healthy sans contrat réel.

SHA actuels revérifiés : T2 `e4b24a1c`, T3 `9b222059`, T4 `fee8c02f`, T5 `21848e54`, T6 `9cf7b1d5`, T7 `4a2b59bc`, T8 `90ee0bee` (SHA complets au registre existant). T2/T4/T5/T7/T8 propres; T3 conserve 23 chemins suivis modifiés et 40 non suivis; T6 conserve 76 chemins suivis modifiés. Checkout MIDAS principal : 1 chemin suivi modifié et 3 non suivis. Aucun WIP repris ou écrasé dans ce delta.

## Contrat d'acceptation — pas une API inventée

Consommer le contrat et le globe **existants** d'OSIRIS autonome après réception du handoff. Déterminer seulement alors le transport, les composants, les endpoints, les versions et les fichiers à compléter. Pas de nouveau moteur géospatial, fournisseur, cache métier parallèle, clé obligatoire ou dépendance ajoutée à l'aveugle.

MIDAS doit rester utilisable sans OSIRIS : aucun import/initialisation OSIRIS bloquant le démarrage, l'authentification, les données MIDAS ou le trading simulé. Chargement à la demande; indisponibilité confinée à la vue optionnelle et affichée honnêtement. Ne pas modifier le registre global pour transformer une configuration absente en faux succès. Configuration, disponibilité, fraîcheur et capacité réellement testée sont des états distincts.

Frontière strictement informative : ni une panne ni une donnée OSIRIS ni un scénario ne doit ouvrir/clore une position, modifier prix/risque/solde/quotas/reçus paper ou déclencher un ordre. Éviter que l'état/fetch OSIRIS partage un verrou, une annulation ou un quota d'exécution MIDAS. Tout besoin contraire requiert une décision canonique explicite, pas une déduction de ce mandat.

### Six couches à vérifier

Toutes les lignes sont **NON VÉRIFIÉES**, y compris leurs sources/licences, faute de livraison OSIRIS. Les exigences ci-dessous ne décrivent pas des capacités déjà présentes.

| Couche | Vérification exigée sur la source canonique |
|---|---|
| Avions | Distinguer observation et trajectoire extrapolée; temps d'observation, couverture/réception, trous, doublons et incertitude de position. |
| Bateaux | Même contrôle de provenance/position; retard et couverture maritime explicités, silence d'une zone différent de zéro bateau. |
| Satellites | Distinguer position observée/calculée; époque et version des éléments utilisés, horizon de validité, incertitude et limites du modèle. |
| Météo | Distinguer observation/prévision; émise à, valide pour, zone, résolution, unités et incertitude; donnée hors fenêtre explicitement périmée. |
| Historique | Intervalle, fuseau UTC, pagination, lacunes, révision et rétention; curseur historique séparé du présent, aucune extrapolation maquillant un trou. |
| Scénarios | Marquage permanent SIMULÉ, hypothèses/version/paramètres et reproductibilité; séparation des observations et interdiction de présenter une simulation comme prévision certaine ou conseil. |

Pour **chaque couche**, afficher dans la vue et ses détails : nom/source originale et lien, producteur et éventuelle transformation, observation/émission et réception, âge/statut de fraîcheur, étendue spatiale/temporelle et trous, précision/incertitudes, licence/version/lien/attribution et restrictions vérifiées. Aucun TTL arbitraire commun aux six couches : utiliser le contrat documenté du fournisseur. Information inconnue = INCONNUE, jamais fraîche/complète/libre par défaut. Les droits de réaffichage, cache et historique doivent être vérifiés avant activation; aucune licence supposée.

### Mobile et repli 2D

Réutiliser les capacités 3D/2D de l'OSIRIS livré et ses contrats, pas une seconde carte. Vérifier absence/perte de contexte WebGL, appareil contraint et retour arrière. Le repli 2D doit garder sélection, emprise, couche, temps, légendes, provenance et distinction scénario/observations; l'absence de données reste visible. Si OSIRIS n'offre pas le repli requis, remonter l'écart au responsable avant transfert d'un périmètre borné.

Prévoir contrôles tactiles/clavier accessibles, texte lisible, réduction des mouvements, chargement progressif et travail arrêté quand la vue est cachée/démontée. Mesurer sur Desktop Chrome et iPhone 14/WebKit, avec jeu de données représentatif et taille consignée : temps d'ouverture, rafraîchissement, frames longues, mémoire et bascule 2D. Aucun « mobile fluide » déclaré à partir d'un test jsdom ou d'une moyenne non mesurée; objectifs à lier au budget/performance canonique reçu.

## Matrice de validation à exécuter après raccordement

Toutes les lignes sont actuellement **BLOQUÉES_SOURCE_OWNER / NON EXÉCUTÉES**, et non PASS/SKIP assimilé à un succès. Employer horloge et transport contrôlés pour les erreurs déterministes, puis recette intégrée liée à un SHA unique; aucun provider réel ni DB distante requis/autorisé implicitement.

| Cas | Assertions requises |
|---|---|
| OSIRIS absent/désactivé | MIDAS démarre, parcours existants utilisables, aucune clé OSIRIS exigée, vue optionnelle indisponible sans erreur globale. |
| Coupure, DNS/5xx, timeout, reconnexion | Attente bornée, annulation au démontage, erreurs explicites, cache autorisé clairement daté, aucune boucle de relance ni promesse bloquante. |
| Quota/429, Retry-After | Respect du délai du contrat, retries bornés/dédupliqués, absence de tempête; quota OSIRIS sans effet sur les admissions paper. |
| Données périmées/futures/incomplètes | Horloge injectée, seuil propre à la source, statut périmé/invalide, couverture inconnue explicite; pas de position ni zéro inventé. |
| Réponses tardives/changement de couche ou temps | Une réponse ancienne ne remplace pas la sélection courante; isolation des scénarios et de l'historique, cache correctement cloisonné. |
| Source/licence/unité absente ou invalide | Attribution/limite visible et activation refusée lorsque droits non démontrés; pas de transformation silencieuse ni label « temps réel » injustifié. |
| WebGL absent/perdu, mobile, mouvement réduit | Repli 2D utilisable avec les mêmes données/temps/provenance, pas de crash global; accessibilité et performance mesurées. |
| Paper sans/avec OSIRIS sain/dégradé | Sur fixtures identiques, mêmes prix admissibles, droits, plafonds, solde fictif, atomicité/idempotence/reçu; aucune écriture ou action réelle OSIRIS. |

Sérialiser build, Chrome/WebKit et PostgreSQL local dédié après marge disque sûre et contrôle des ports. T7 examine le parcours rendu; T8 reçoit le SHA intégré exact et vérifie les assertions indépendamment. Ces validations ne sont pas déclarées lancées par la seule publication d'un handoff.

## Résultats livrés et reprise

Ce delta livre **le suivi et les critères**, pas du code OSIRIS : EXIGENCE=SUIVIE, CODE=NON_IMPLÉMENTÉ, TESTÉ=NON, INTÉGRÉ=NON, DÉPLOYÉ=NON. Le contrôle de diff et l'identité des entrées produit/dépendances sont vérifiés séparément avant commit puis liés au SHA publié dans la boîte T1. Ils ne valent pas tests de coupure/quotas/mobile OSIRIS.

Contrôles de ce delta, le 12 octobre 2026 à 10:28 UTC : `git diff --check` PASS; trois liens documentaires locaux résolus; seuls les trois fichiers documentaires annoncés changent. Vérification SHA256 des **1002 entrées** du manifeste unitaire `integrated-gates/2026-10-12T03-22-59-019Z-unit.json` : zéro différence, empreinte produit `53042f9de5564527299b412a7ab3549a9b56850ea30e78b583996a5a27d32553`. Les quatre arbres de dépendances (17/28/11/2 fichiers) et `node_modules/.package-lock.json` correspondent à leurs empreintes. `detect_changes({repo:'midas-t1-20261012',scope:'staged'})` : trois fichiers, six sections documentaires, zéro parcours affecté, risque LOW; index ancien/partiel, les noms de sections reflètent sa base et ne certifient pas le produit exhaustivement. Contrôle Git direct : aucun delta source/test/configuration.

Preuve paper déjà disponible sur le produit `8870071c...` : 48 tests paper/PGlite PASS, et suites de l'assemblage détaillées dans [INTEGRATION-FINALE.md](INTEGRATION-FINALE.md). Ne pas rejouer des PASS inchangés pour un delta uniquement documentaire; contrôler que les sources/tests/configs/dépendances restent identiques. **La non-régression avec OSIRIS raccordé reste non testée.** Build/démarrage/browser/PG final et recette indépendante T8 étaient déjà non qualifiés, ils le restent. Les huit deltas ChatGPT non récupérés et la provenance immuable des quatre packages locaux restent ouverts dans le suivi général.

Déblocage indispensable : **chemin ou dépôt accessible de l'OSIRIS autonome, avec SHA/contrat/globe et handoff du responsable précisant les fichiers transférables**. T1 réconciliera cette livraison avant tout complément. Le second prérequis des validations lourdes est la marge disque sûre; aucune suppression de WIP/source/worktree n'est autorisée par cette exigence. Ne pas annoncer l'intégration terminée tant que la matrice ci-dessus n'a pas de preuves sur le SHA final.
