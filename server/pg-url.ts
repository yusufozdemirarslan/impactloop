// PostgreSQL URL helpers shared by the server (server/db.ts) and the database scripts (scripts/db-admin.ts).

/**
 * The URL node-postgres is given. Neon's URLs say sslmode=require, which node-postgres already treats as verify-full (it
 * checks the certificate) and warns about on every start; naming verify-full keeps that behaviour without the warning.
 */
export function poolUrl(url: string) {
  return url.replace(/([?&]sslmode=)(require|prefer|verify-ca)\b/, '$1verify-full')
}

/**
 * A URL fit to print: no password and no query, which can carry options (CLAUDE.md rule 1). A URL whose path still holds
 * an "@" was misread (a password with an unencoded "/" splits it), so it could hold the password and is not printed.
 */
export function maskUrl(url: string) {
  try {
    const u = new URL(url)
    if (u.pathname.includes('@') || decodeURIComponent(u.pathname).includes('@')) return '(unreadable database URL)'
    return `${u.protocol}//${u.username ? `${u.username}@` : ''}${u.host}${u.pathname}`
  } catch {
    return '(unreadable database URL)'
  }
}
