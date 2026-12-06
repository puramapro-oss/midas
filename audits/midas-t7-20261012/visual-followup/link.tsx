import React from 'react';
type FixtureLinkProps = React.ComponentPropsWithoutRef<'a'> & { prefetch?: boolean };
export default function Link({ href, children, prefetch: _prefetch, ...props }: FixtureLinkProps) {
  const page = String(href).split('/')[2] || 'paper';
  return <a {...props} href={'/view?page='+encodeURIComponent(page)+'&scenario=loaded'}>{children}</a>;
}
