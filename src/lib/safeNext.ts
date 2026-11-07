/**
 * Where to go after signing in: a path on this site, or the fallback. The value is parsed the way the
 * browser will parse it, so "//host", "/.//host", "/\host" and control characters can never lead to another site.
 * "/" is the public landing page now and once was Home, so a sign-in that names it goes to the fallback, the role's
 * own home, as it did before.
 */
export function safeNext(next: string | null, fallback: string, origin: string) {
  if (!next || !next.startsWith('/') || /[\\\u0000-\u001f\u007f]/.test(next)) return fallback
  try {
    const url = new URL(next, origin)
    const path = url.pathname.toLowerCase()
    if (url.origin !== origin || path === '/' || path.startsWith('/login') || path.startsWith('/welcome')) return fallback
    const target = url.pathname + url.search + url.hash
    // The parsed path has lost its dot segments, so "/.//host" is now "//host", which the browser reads as another
    // site: only a value that reads back as the address checked here is returned (auth-1).
    return new URL(target, origin).href === url.href ? target : fallback
  } catch {
    return fallback
  }
}
