import tls from "node:tls";

const TLS_TIMEOUT_MS = 6000;

export interface SslCheckResult {
  status: "valid" | "expiring_soon" | "expired" | "hostname_mismatch" | "invalid" | "unknown";
  daysRemaining: number | null;
  issuer: string | null;
  error: string | null;
}

export function checkSsl(host: string, port = 443): Promise<SslCheckResult> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (r: SslCheckResult) => {
      if (settled) return;
      settled = true;
      try {
        socket.end();
      } catch {
        /* ignore */
      }
      resolve(r);
    };

    const socket = tls.connect(
      {
        host,
        port,
        servername: host,
        rejectUnauthorized: false,
        timeout: TLS_TIMEOUT_MS,
      },
      () => {
        try {
          const cert = socket.getPeerCertificate(false);
          if (!cert || Object.keys(cert).length === 0) {
            return finish({
              status: "invalid",
              daysRemaining: null,
              issuer: null,
              error: "No certificate presented",
            });
          }
          const validTo = cert.valid_to ? new Date(cert.valid_to) : null;
          const daysRemaining = validTo
            ? Math.floor((validTo.getTime() - Date.now()) / 86400000)
            : null;
          const flatten = (v: string | string[] | undefined): string | null => {
            if (!v) return null;
            return Array.isArray(v) ? v.join(", ") : v;
          };
          const issuer =
            flatten(cert.issuer?.O) || flatten(cert.issuer?.CN) || null;

          if (!socket.authorized) {
            const reason = socket.authorizationError?.toString() || "";
            if (/hostname/i.test(reason) || /altname/i.test(reason)) {
              return finish({
                status: "hostname_mismatch",
                daysRemaining,
                issuer,
                error: reason,
              });
            }
            if (daysRemaining !== null && daysRemaining < 0) {
              return finish({
                status: "expired",
                daysRemaining,
                issuer,
                error: reason || "Certificate expired",
              });
            }
            return finish({
              status: "invalid",
              daysRemaining,
              issuer,
              error: reason || "Certificate not authorized",
            });
          }
          if (daysRemaining !== null && daysRemaining < 0) {
            return finish({
              status: "expired",
              daysRemaining,
              issuer,
              error: "Certificate expired",
            });
          }
          if (daysRemaining !== null && daysRemaining < 14) {
            return finish({
              status: "expiring_soon",
              daysRemaining,
              issuer,
              error: null,
            });
          }
          return finish({
            status: "valid",
            daysRemaining,
            issuer,
            error: null,
          });
        } catch (e) {
          finish({
            status: "unknown",
            daysRemaining: null,
            issuer: null,
            error: e instanceof Error ? e.message : String(e),
          });
        }
      },
    );

    socket.on("error", (err) => {
      finish({
        status: "unknown",
        daysRemaining: null,
        issuer: null,
        error: err.message,
      });
    });
    socket.on("timeout", () => {
      finish({
        status: "unknown",
        daysRemaining: null,
        issuer: null,
        error: "TLS handshake timeout",
      });
    });
  });
}
