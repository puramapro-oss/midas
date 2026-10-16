# MIDAS personnel — profil canari MetaApi non activé

Ce document ne modifie aucun coffre et n'autorise aucun ordre. Les plafonds
production approuvés restent inchangés.

## Constat fournisseur vérifié

Pour `EURUSD`, MetaApi expose actuellement :

- volume minimal : `0.01` lot ;
- pas de volume : `0.01` lot ;
- taille de contrat : `100000` ;
- montant notionnel minimal observé : `1122.55 USD`.

Le plafond production Vantage approuvé de `100 USD` par ordre interdit donc
correctement tout ordre minimal du fournisseur.

## Profil compatible proposé pour un premier test distinct

Ce profil est une proposition à approuver séparément avant toute inscription :

| Limite | Valeur proposée |
|---|---:|
| Montant notionnel maximal par ordre | `1250 USD` |
| Exposition maximale | `1250 USD` |
| Perte journalière maximale | `25 USD` |
| Positions ouvertes maximales | `1` |
| Levier maximal | `1` |
| Âge maximal des données | `5000 ms` |
| Spread maximal | `25 bps` |
| Slippage maximal | `20 bps` |

Le plafond notionnel de `1250 USD` laisse environ 11 % de marge au-dessus du
minimum observé. L'admission serveur doit toujours relire la spécification et
le prix réels ; elle refuse l'ordre si le minimum courant dépasse ce plafond.
Le premier test devra employer exactement `0.01` lot, une seule position et les
stops validés, après confirmation explicite du compte, du marché, du côté et du
montant.
