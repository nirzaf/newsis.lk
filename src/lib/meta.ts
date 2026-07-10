export function setMetaDescription(description: string) {
  let meta = document.querySelector(
    'meta[name="description"]'
  ) as HTMLMetaElement | null;

  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'description';
    document.head.appendChild(meta);
  }

  meta.content = description;
}

export function setCanonicalUrl(pathname: string) {
  let link = document.querySelector(
    'link[rel="canonical"]'
  ) as HTMLLinkElement | null;

  if (!link) {
    link = document.createElement('link');
    link.rel = 'canonical';
    document.head.appendChild(link);
  }

  const baseUrl = 'https://www.newsis.lk';
  // Avoid trailing slash on root, e.g. https://www.newsis.lk instead of https://www.newsis.lk/
  link.href = `${baseUrl}${pathname === '/' ? '' : pathname}`;
}
