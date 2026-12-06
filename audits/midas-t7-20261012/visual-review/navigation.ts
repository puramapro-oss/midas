export const usePathname = () => '/dashboard/' + (new URLSearchParams(location.search).get('page') || 'paper');
export const useRouter = () => ({ push: () => {}, replace: () => {} });
export const useSearchParams = () => new URLSearchParams(location.search);
