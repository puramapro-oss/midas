export function getSupabaseStorageKey(publicSupabaseUrl: string): string {
  return `sb-${new URL(publicSupabaseUrl).hostname.split('.')[0]}-auth-token`;
}
