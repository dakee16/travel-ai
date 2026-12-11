/**
 * Your place in a trip (member id + secret token), kept in this browser only.
 * Clearing site data means joining again; accounts come with phone sign-in.
 */
export interface Session {
  memberId: string;
  token: string;
}

const key = (code: string) => `tragent:trip:${code}`;

export function loadSession(code: string): Session | null {
  try {
    const raw = window.localStorage.getItem(key(code));
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function saveSession(code: string, session: Session) {
  try {
    window.localStorage.setItem(key(code), JSON.stringify(session));
  } catch {
    // Private mode or storage full: the person stays signed in until they reload.
  }
}

export function clearSession(code: string) {
  try {
    window.localStorage.removeItem(key(code));
  } catch {
    // Nothing to clear.
  }
}
