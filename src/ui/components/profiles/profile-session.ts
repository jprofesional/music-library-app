// Signing in and out in the UI (BL-18). Changing profile reloads the page: the new profile's settings, library and
// playlists load from scratch, and the play queue, which belongs to the window, starts empty (FR-83).
import { api, setSession, type SessionInfo } from '../../api';

/** Asks the next start to show the admin sign-in instead of signing the only profile in automatically. */
const ADMIN_SIGN_IN = 'mla-admin-sign-in';

/** Who is signed in for this window: its session, or else the profile signed in automatically, if there is one. */
export async function currentSession(): Promise<SessionInfo> {
  const current = await api.session().catch((): SessionInfo => ({ kind: null }));
  if (current.kind) return current;
  setSession(null);
  if (sessionStorage.getItem(ADMIN_SIGN_IN)) return { kind: null };
  const { automatic } = await api.profiles();
  if (automatic === null) return { kind: null };
  setSession((await api.signIn({ profileId: automatic })).token);
  return api.session();
}

/** Fired when the signed-in profile changes in a way the sidebar shows (e.g. it sets or removes its password). */
export const PROFILE_CHANGED = 'mla-profile-changed';
export const profileChanged = () => window.dispatchEvent(new Event(PROFILE_CHANGED));

/** Whether the picker should open the admin sign-in ("Manage profiles"). */
export const wantsAdminSignIn = () => !!sessionStorage.getItem(ADMIN_SIGN_IN);

export async function signIn(body: { profileId?: number; admin?: boolean; password?: string }): Promise<void> {
  const { token } = await api.signIn(body);
  sessionStorage.removeItem(ADMIN_SIGN_IN);
  setSession(token);
  location.reload();
}

export async function signOut(): Promise<void> {
  await api.signOut().catch(() => undefined);
  setSession(null);
  location.reload();
}

/** Leaves the automatic profile for the admin sign-in. */
export function manageProfiles(): void {
  sessionStorage.setItem(ADMIN_SIGN_IN, '1');
  void signOut();
}

/** Back from the admin sign-in to the profiles (signing the only one in automatically again). */
export function leaveAdminSignIn(): void {
  sessionStorage.removeItem(ADMIN_SIGN_IN);
  location.reload();
}
