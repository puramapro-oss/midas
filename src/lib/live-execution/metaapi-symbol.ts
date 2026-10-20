/** Literal broker names, including case-sensitive suffixes, never URL fragments. */
export function isMetaApiBrokerSymbol(symbol: string): boolean {
  return typeof symbol === 'string' && /^(?=.*[A-Za-z0-9])[A-Za-z0-9#.&+_:-]{1,32}$/.test(symbol);
}

export function isMetaApiIntentSymbol(symbol: string): boolean {
  return isMetaApiBrokerSymbol(symbol) || /^[A-Z0-9]{3,8}\/[A-Z0-9]{3,8}$/.test(symbol);
}
