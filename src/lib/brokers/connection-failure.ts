// Return only fixed diagnostics. Provider exceptions may contain keys, signatures
// or response bodies and must never be serialized or logged here.
export function brokerConnectionFailure(error: unknown): { code: string; message: string; status: number } {
  const name = error instanceof Error ? error.name : '';
  const message = error instanceof Error ? error.message : '';
  if (message === 'ENCRYPTION_KEY must be a 32-byte hex key') return {
    code: 'BROKER_ENCRYPTION_UNAVAILABLE', status: 503,
    message: 'Le chiffrement des connexions est indisponible côté serveur. Ne recrée pas de clé courtier.',
  };
  if (name === 'ZodError') return { code: 'BROKER_INPUT_INVALID', status: 400,
    message: 'Formulaire invalide : vérifie les champs et l’environnement sélectionné.' };
  if (/EAPI:Invalid nonce/.test(message)) return { code: 'KRAKEN_NONCE_REJECTED', status: 422,
    message: 'Kraken a refusé le compteur de requêtes. Ne recrée pas de clé ; une vérification serveur est nécessaire.' };
  if (/EAPI:Invalid (key|signature)|EAPI:Invalid signature/.test(message)) return {
    code: 'KRAKEN_AUTH_REJECTED', status: 422,
    message: 'Kraken a refusé l’authentification. Vérifie la paire de clés, la restriction IP et l’éventuelle 2FA API chez Kraken.',
  };
  if (message === 'KRAKEN_LIVE_PERMISSIONS_UNSAFE') return { code: 'KRAKEN_LIVE_PERMISSIONS_UNSAFE', status: 422,
    message: 'Droits Kraken incomplets ou trop étendus : trading et clôture requis, restriction IP obligatoire, dépôts et retraits interdits.' };
  if (/Permission denied|PermissionDenied/.test(message) || name === 'PermissionDenied') return {
    code: 'BROKER_PERMISSION_DENIED', status: 422,
    message: 'Le fournisseur refuse cette lecture. Vérifie ses permissions API et la restriction IP ; aucun ordre n’a été envoyé.',
  };
  if (message === 'VALIDATION_TIMEOUT' || name === 'RequestTimeout' || name === 'TimeoutError') return {
    code: 'BROKER_VALIDATION_TIMEOUT', status: 504,
    message: 'Le fournisseur n’a pas confirmé la lecture dans le délai prévu. Réessaie sans créer de nouvelle clé.',
  };
  return { code: 'BROKER_NOT_VERIFIED', status: 422,
    message: 'Connexion non vérifiée. Vérifie le compte, les permissions et le réseau.' };
}
