# Préparation du déploiement coordonné — T1 MIDAS

État : **préparé, non exécuté**. Aucun ACK de fenêtre infrastructure reçu.
Baseline déployée : `813580358398ad2aea348d655d3ad9e9401e8010`.
Reprise locale : `7b6404c3e4c4054bfe9e2d4b77fdb9852ed320fd`.

## Contenu et preuves

- SL/TP et métadonnées broker : commit `de9b29d756d4f35de4dc6c52f6b4268c3cf0b21e`.
- Symboles MetaApi : commit `7fa79e6ddbc3f6bac8bd9b33be7142df33bacfed`.
- Migration préparée `20261020140000_live_approval_existing_consent.sql` :
  l'approbation consomme uniquement la demande pending exacte sous verrou ;
  aucune insertion/résurrection ni modification d'une ligne lors de la migration.
- Outil démo en lecture seule, documentation à jour ; aucune intégration à un
  worker ou tâche automatique de production.
- Les249tests, TypeScript/lint/build du lot précédent sont réutilisés pour les
  sources inchangées. Preuves différentielles dans `audits/midas-t1-blockers-20261020`.
- Avant empaquetage, fixer le SHA complet du candidat commité et vérifier le
  manifeste de ce lot ; ne pas archiver les `.env`, tokens, `node_modules` ou WIP.
  L'archive doit provenir du commit, et ses empreintes doivent être comparées sur OVH.

## Coordination stockage et fenêtre

Destinataires : responsable infrastructure FINAL16 T08 et coordinateur FINAL16,
via la demande T1 existante `REQUEST-OVH-SPACE-20261020.md` dans le registre partagé.
Leurs claims et fichiers restent intacts. Aucun ACK n'est déduit d'une absence
de processus visible.

Contrôle 20 octobre13:49UTC : libre8390754304octets ; seuil8Gio non atteint,
déficit199180288octets avant variations. Les caches MIDAS sûrs et suffisamment
volumineux ont déjà été récupérés. Les entrées restantes sont partagées ou petites.
Responsable infrastructure : dégager de la marge uniquement sur son périmètre
autorisé, fournir preuve d'espace et créneau sans maintenance concurrente.

Au début de la fenêtre, recontrôler LOCKS, ACK, espace, état des quatre services
MIDAS et processus de build/maintenance. Minimum8Gio avant construction et5Gio
pendant, en tenant compte de la sauvegarde à produire. Ne pas abaisser les seuils.
Pas de prune global, `docker buildx history`, suppression de release, volume,
sauvegarde, secret, staging ou artefact tiers.

## Séquence proposée à l'opérateur T1

1. Vérifier release/image baseline existantes, coffre et sauvegarde du token
   `runtime/metaapi-rotation-5tcju79c` sans valeur affichée ; ne pas refaire la rotation.
2. Produire une sauvegarde MIDAS fraîche via `backup-production.sh`, chiffrement
   existant, contrôle des empreintes et copie hors hôte. Vérifier déchiffrement et
   inventaire de restauration sans restaurer la production. Ne pas relancer de
   sauvegarde physique Supabase partagé.
3. Comparer risques, consentements et protections avant opération. Faire vérifier
   le candidat et sa liste exacte de migrations ; aucune migration applicative
   supplémentaire hors plan. Qualifier/appliquer la seule fonction d'approbation
   corrigée dans une transaction, sans appel d'approbation ni écriture de consentement.
4. Construire uniquement l'image MIDAS du commit fixé, depuis sa release immuable.
   Réutiliser les scripts opérationnels T1 existants en revalidant leurs références
   de SHA et d'image ; aucune construction parallèle du même candidat.
5. Valider Compose sans en afficher les secrets (`config --quiet`).
   Recréer uniquement `app watchdog live-worker analysis-worker` dans le projet
   `purama-midas`, `up -d --no-build --no-deps --force-recreate`.
   Ne pas redémarrer PostgreSQL, Supabase, Traefik, Valkey, staging ou autre app.
6. Vérifier quatre services sains, version de l'image, préflight, HTTPS/login,
   refus serveur d'un intent sans autorisation, deux consentements inchangés,
   LIVEfalse/D2A/NIYAMADENIED/arrêts actifs. Comparer les conteneurs tiers à l'état
   précédent. Les preuves du token authentifié/marge existent ; actualiser seulement
   les contrôles affectés ou expirés, jamais une cotation pour autoriser un ordre.
7. Enregistrer reçu de déploiement et rollback, ou revenir immédiatement à l'image
   baseline si une vérification nécessaire échoue.

## Retour arrière

Restaurer uniquement les quatre services MIDAS avec le Compose et l'image8135803
vérifiés ; conserver le coffre actuel et le nouveau token. Réutiliser
`rollback-production.sh` après contrôle de ses références et de la présence des
quatre services dans cette baseline. Aucun `docker compose down`, volume ou dump
à restaurer pour un retour d'image.

La migration d'approbation est compatible avec l'ancien applicatif et doit rester :
revenir à l'ancien UPSERT réintroduirait la résurrection de consentements révoqués.
En cas de défaut de la procédure d'approbation, conserver les consentements pending
et l'exécution désactivée jusqu'à correction ; ne pas rétablir une fonction permissive.

Le rollback de token est indépendant et décrit dans le rapport catalogue ; il
n'est pas déclenché par un simple retour d'image. Ne jamais restaurer un ancien
`.env` complet et écraser les protections/configurations actuelles.

## Conditions qui restent distinctes

Déployer les correctifs ne qualifie ni un ordre ni une approbation. Les étapes
démo, la décision financière mandatée, puis l'autorisation du premier ordre ou
de la politique d'exécution sont décrites séparément. Aucun de ces droits n'est
déduit du présent plan.
