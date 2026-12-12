/**
 * Your place in a trip (member id + secret token), kept in this browser only.
 * Clearing site data means joining again; accounts come with phone sign-in.
 */
export interface Session {
  memberId: string;
  token: string;
}

const key = (code: string) => `iko:trip:${code}`;
/** Where sessions were kept before the rename to Iko. Moved over on first load. */
const oldKey = (code: string) => `tragent:trip:${code}`;

export function loadSession(code: string): Session | null {
  try {
    let raw = window.localStorage.getItem(key(code));
    if (!raw) {
      raw = window.localStorage.getItem(oldKey(code));
      if (raw) {
        window.localStorage.setItem(key(code), raw);
        window.localStorage.removeItem(oldKey(code));
      }
    }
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
