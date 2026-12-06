# Dossier de promotion préparé — aucune autorisation acquise

État : BLOCKED. Ce document ne déclenche ni déploiement, ni activation réelle.
Il doit être approuvé explicitement après les conditions du rapport et la QA T08.

Gate actuellement non satisfaite : E2E WebKit FAIL strict (deux pageerrors,
mécanisme moteur reproduit hors application). L’E2E complet porte sur un build
du même SHA ; l’artefact OCI exact a reçu un smoke test seulement. Ces points
doivent être clos par T05 puis revus par T08 avant une demande de promotion.

- Source : `760adaf0c8192256fbff002344f119253efcc7ef`.
- Arbre : `d543d08e257ac086a0f4b659665dea23bdf0d80a`.
- Image : `sha256:577707603f0d439856251a6a317b51a2b48d3137f89b1d28f4e2d29f7cbfc69c`.
- Configuration OCI : `sha256:00c9eb2306bf63333780a7f4e2ba0645aecc1a118a8abcd768979a9fdffaa3bd`.
- Archive sur disque additionnel : `/srv/purama-data/midas-technical-closure-f6d3c37-20261027/candidate-760adaf.oci.tar`.
- Empreinte archive : `4e15e7ac634b34b080ea80f478f683ab7bbcfec66cda437be5699d344e5e1326`.
- Services exclusivement visés : `purama-midas`, `purama-midas-watchdog`,
  `purama-midas-live-worker`, `purama-midas-analysis-worker`.
- Rollback actuellement en production : `sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3`, source `6356c2b9478bc730523c72c98f6a9f53a164e825`.
- Sauvegarde restaurée : `20261027T205440Z` ; copie chiffrée hors OVH vérifiée.
  Recontrôler la fraîcheur juste avant promotion ; échéance actuelle 22:54:40 UTC.
- Aucun changement SQL/migration requis par le delta login. Aucune migration
  financière déjà appliquée ne doit être rejouée.
- Gardes à conserver pendant la promotion : false/A/DENIED, halt=true.

À renseigner par l’autorité avant l’opération : identité et mandat de l’opérateur,
fenêtre UTC début/fin, référence de décision, SHA des preuves relues par T08 et
confirmation explicite du périmètre des quatre services ci-dessus. Aucun champ
n’est prérempli avec une approbation fictive. L’absence de réponse ne vaut pas ACK.

L’opérateur vérifie les identités, la santé initiale et la restauration, puis
utilise le chemin de promotion existant. Il vérifie après bascule l’image de
chacun des quatre services, leur santé/restarts, l’accès HTTPS, le comportement
login et les gardes persistantes. À la première régression : interrompre la
promotion, maintenir l’arrêt, revenir au manifeste b9c754 qualifié et vérifier
les quatre services. `deploy/ovh/rollback-production.sh` reste la procédure
canonique à relire pour la release correspondante. Aucun essai de bascule n’a
été exécuté en production dans cette mission.

La validation de cette promotion ne constitue pas l’approbation financière
NIYAMA, le réarmement ou l’autorisation du premier ordre réel. Ces étapes sont
préparées séparément dans `APPROVAL-AND-REARM.md` et restent conditionnelles à la
qualification broker démo, aux décisions applicables et à la réconciliation.
