import Negotiator from 'negotiator';
import { getRequestConfig } from 'next-intl/server';
import { cookies, headers } from 'next/headers';
import { defaultLocale, isLocale, locales } from './locales';

export { defaultLocale, locales, type Locale } from './locales';

export default getRequestConfig(async () => {
  const cookieLocale = (await cookies()).get('midas-locale')?.value;
  let locale = defaultLocale;
  if (isLocale(cookieLocale)) {
    locale = cookieLocale;
  } else {
    const acceptLanguage = (await headers()).get('accept-language') ?? '';
    const preferred = new Negotiator({
      headers: { 'accept-language': acceptLanguage.replace(/;\s+q=/gi, ';q=') },
    }).language([...locales]);
    if (isLocale(preferred)) locale = preferred;
  }

  return {
    locale,
    messages: (await import(`../../messages/${locale}.json`)).default,
  };
});
