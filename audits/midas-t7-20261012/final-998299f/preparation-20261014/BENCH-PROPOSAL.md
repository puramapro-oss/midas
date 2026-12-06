# Proposition T7 à T1 — banc isolé, non lancé

État au13 octobre2026 23:17:29UTC : aucun listener observé par `lsof -nP -iTCP:<port> -sTCP:LISTEN` sur4717,4718,4719 (code1, sorties vides). Aucun bind testé ni port réservé.4717 est la proposition prioritaire et la seule origine visuelle précédemment autorisée à T7 ;4718/4719 sont des alternatives à attribuer explicitement, pas des autorisations existantes.

## Voie intégrée recommandée : réutilisation sérialisée après allocation

Le `tests/authenticated/run-local.mjs` committé998299f fixe le root à son propre worktree, construit `.next`, impose Next4611/TLS4612 et réutilise backend4643 avec ports T1. Modifier seulement `PORT=4717` ne l'isole pas et ne doit pas être tenté. Le fichier est maintenant en WIP T1 : son prochain blob peut changer ces contraintes. Aucun harnais T1 modifié/copié ou lancé ici.

Après nouveau SHA propre, ACK/release T8 et allocation, utiliser le build/backend synthétique T1 et une extension QA T7 seulement. T1 doit fournir le point d'entrée exact et préciser les origines loopback nécessaires ; l'ancienne autorisation visuelle4717 ne vaut pas autorisation de visiter4612. Conserver guards réseau, CSP et authentification locales, pageerrors non filtrées et fixtures canoniques. L'extension garde son contexte vivant le temps d'observer/saisir/capturer ; elle ne modifie pas les fichiers E2E T8. Cette voie permet le verdict intégré après libération du banc.

## Option parallèle soumise à allocation T1 : rendu de composants sur4717

Pour avancer seulement sur V01/V02 et les cas courts/longs/register, T1 peut attribuer un serveur statique127.0.0.1:4717, titre « MIDAS T7 — recette synthétique », dans un nouveau sous-dossier du dossier QA T7. Entrées uniquement depuis les blobs du SHA final annoncé ; CSS/assets exacts et empreintes dépendances consignés. Bundle et cache dans ce dossier, jamais `.next`/node_modules/config du candidat ; aucun build Next complet ou installation concurrente. Ancien banc27b9e5a non relancé tel quel.

Ce serveur n'a ni API, Auth, DB ni seconde logique métier. Réponses strictement synthétiques selon fixtures/contrats reçus, accès externe bloqué, aucun secret chargé. Une compilation minimale n'est déclenchée qu'après allocation explicite du créneau/CPU/port et du périmètre : la passation actuelle demande le banc Auth commun et interdit un second serveur logique. Un bundle de composants ne peut donc pas être présenté comme la recette intégrée, ni qualifier RSC, cookies, refresh, SQL ou contrats API. Si T1 souhaite ce parallélisme, son allocation doit l'indiquer ; autrement la voie sérialisée reste celle à exécuter.

URLs seulement proposées, actuellement hors ligne : `http://127.0.0.1:4717/view?page=paper&scenario=long` et `http://127.0.0.1:4717/view?page=register&scenario=invalid`. La route exacte définitive sera fournie après construction autorisée. Aucun utilisateur n'a à ouvrir ces URLs maintenant.

## Navigateur dédié sans fenêtre privée

La préparation T7 b00f155 a déjà relevé Playwright1.62.1/Node24.21.0 et binaires Chromium1234/WebKit2336 ; les nouvelles preuves T8 démontrent leur exécution dans le banc synthétique. Réutiliser les exécutables disponibles après contrôle léger de leur existence à l'allocation. Nouveau processus de test et `browser.newContext()` non persistant ; aucun terminal/session Codex nouveau, aucun profil utilisateur, attach CDP, Safari personnel, inventaire de fenêtres ou autre site.

Garder seulement les origines locales expressément attribuées ; capture via ce contexte puis affichage effectif des PNG. Séquences clavier réelles dans ce contexte, captures après déplacement du focus, état avant/après erreur/reprise et scroll. Viewports320×740,390×844,1440×1000 ; données T1 valides courtes/longues/absentes et invalides selon contrat, sans valeurs financières inventées pour le produit. Captures de viewport en plus de fullPage pour éléments fixes. Vérifier reduced-motion par observation de l'état stabilisé et de l'absence de mouvement pertinent.

Le zoom200% doit être celui du navigateur dédié, mesuré/observé ; ni deviceScaleFactor, ni zoom CSS, ni rétrécissement du viewport ne suffisent. Si l'outil ne peut exercer et attester le zoom natif ou une annonce lecteur d'écran, enregistrer NON TESTÉ, sans chercher une fenêtre privée ni contourner le refus antérieur.

Clôture après exécution : PID et cwd des seuls enfants T7 enregistrés, arrêt de ces seuls enfants, captures/mesures/SHA conservés, publication de libération dans T7.md. Au présent jalon : aucun enfant créé, aucun port retenu, aucune action de teardown nécessaire.
