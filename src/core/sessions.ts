// Who is signed in (BL-18). Each sign-in is a session of its own, named by a random token the UI keeps for its window
// or tab (so two browser tabs of the Docker test version can use different profiles). Sessions only live while the core
// runs: after a restart everyone signs in again, except the only profile without a password, signed in automatically.
import { randomBytes } from 'node:crypto';
import type { FastifyRequest } from 'fastify';

export type Session =
  | { kind: 'working'; profileId: number }
  /** `mustChangePassword`: signed in with the default password, which has to be changed before anything else. */
  | { kind: 'admin'; mustChangePassword: boolean };

/** The header the UI sends its session in; media URLs (audio, covers) carry it as the `session` query parameter. */
export const SESSION_HEADER = 'x-mla-session';

export class Sessions {
  private readonly byToken = new Map<string, Session>();

  create(session: Session): string {
    const token = randomBytes(24).toString('base64url');
    this.byToken.set(token, session);
    return token;
  }

  get(token: string | undefined): Session | null {
    return (token && this.byToken.get(token)) || null;
  }

  update(token: string, session: Session): void {
    if (this.byToken.has(token)) this.byToken.set(token, session);
  }

  delete(token: string | undefined): void {
    if (token) this.byToken.delete(token);
  }

  /** Signs everyone out (all data was deleted). */
  clear(): void {
    this.byToken.clear();
  }

  /** Signs out every session of a working profile (deactivated, deleted, or its password changed by the admin). */
  endProfile(profileId: number): void {
    for (const [token, s] of this.byToken) if (s.kind === 'working' && s.profileId === profileId) this.byToken.delete(token);
  }
}

/** The session token a request carries, if any. */
export function sessionToken(req: FastifyRequest): string | undefined {
  const header = req.headers[SESSION_HEADER];
  if (typeof header === 'string' && header) return header;
  const query = (req.query as Record<string, unknown> | undefined)?.session;
  return typeof query === 'string' && query ? query : undefined;
}
