/**
 * Explicit, environment-aware PostgreSQL TLS configuration.
 *
 * Remote connections verify the server certificate chain and hostname using
 * Node's system CA bundle (or an optional PEM bundle supplied via DATABASE_CA_PEM).
 * Certificate verification is NEVER disabled. Local development may opt out
 * explicitly via localhost/127.0.0.1 or sslmode=disable.
 */
export type DatabaseSslOption = false | { rejectUnauthorized: true; ca?: string };

export function resolveDatabaseSsl(
  url: URL,
  env: { DATABASE_CA_PEM?: string } = process.env as { DATABASE_CA_PEM?: string },
): DatabaseSslOption {
  const hostname = url.hostname.toLowerCase();
  const sslMode = url.searchParams.get("sslmode");
  const isLocal = hostname === "localhost" || hostname === "127.0.0.1";

  if (sslMode === "disable" || isLocal) return false;

  const ca = env.DATABASE_CA_PEM?.replace(/\\n/g, "\n").trim();
  return ca ? { rejectUnauthorized: true, ca } : { rejectUnauthorized: true };
}
