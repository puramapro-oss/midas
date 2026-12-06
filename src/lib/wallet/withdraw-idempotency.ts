// Résolution de la clé d'idempotence Stripe pour un retrait wallet.
//
// Bug corrigé : WithdrawButton générait un crypto.randomUUID() NEUF à chaque appel de
// submit(), y compris lors d'un retry après erreur réseau/timeout — ce qui annule
// totalement la protection idempotencyKey. Si la 1ère requête a réussi côté serveur
// (débit + transfer Stripe créés) mais que la réponse n'est jamais arrivée au client
// (connexion coupée), l'utilisateur qui clique à nouveau "Confirmer" envoie une clé
// différente : Stripe traite ça comme un 2e transfert distinct → double retrait réel.
//
// Règle : tant que l'intention de retrait ne change pas (même montant, modal toujours
// ouvert), on réutilise la même clé entre tentatives. Un montant différent = une
// nouvelle intention = nouvelle clé.

export interface WithdrawIdempotencyState {
  key: string;
  amountEur: number;
}

export function resolveWithdrawIdempotencyKey(
  current: WithdrawIdempotencyState | null,
  amountEur: number,
  generate: () => string = () => crypto.randomUUID(),
): WithdrawIdempotencyState {
  if (current && current.amountEur === amountEur) return current;
  return { key: generate(), amountEur };
}
