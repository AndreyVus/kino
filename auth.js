// Anmeldung über Supabase Auth (E-Mail + Passwort). Braucht config.js.
const SESSION_KEY = 'kino.session';

// Nur die Sitzung des aktuell eingestellten Projekts verwenden
function getSession() {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY));
    return s && s.url === loadSettings().supabaseUrl ? s : null;
  } catch (e) { return null; }
}

async function authRequest(grant, body) {
  const s = loadSettings();
  const res = await fetch(s.supabaseUrl + '/auth/v1/token?grant_type=' + grant, {
    method: 'POST',
    headers: { apikey: s.supabaseKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.msg || data.error_description || 'HTTP ' + res.status);
    err.status = res.status;
    throw err;
  }
  localStorage.setItem(SESSION_KEY, JSON.stringify({
    url: s.supabaseUrl,
    email: data.user?.email,
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + data.expires_in
  }));
}

function login(email, password) {
  return authRequest('password', { email, password });
}

// Gültiges Token oder null; läuft es bald ab, wird es erneuert
async function accessToken() {
  let s = getSession();
  if (!s) return null;
  if (s.expires_at - 60 < Date.now() / 1000) {
    try {
      await authRequest('refresh_token', { refresh_token: s.refresh_token });
    } catch (err) {
      if (err.status === 400 || err.status === 401) { localStorage.removeItem(SESSION_KEY); return null; }
      throw err;
    }
    s = getSession();
  }
  return s.access_token;
}

// Header für Schreibzugriffe
async function writeHeaders() {
  const token = await accessToken();
  if (!token) throw new Error('Bitte zuerst anmelden');
  return {
    apikey: loadSettings().supabaseKey,
    Authorization: 'Bearer ' + token,
    'Content-Type': 'application/json',
    Prefer: 'return=representation'
  };
}

async function logout() {
  const s = getSession();
  localStorage.removeItem(SESSION_KEY);
  if (!s) return;
  await fetch(s.url + '/auth/v1/logout?scope=local', {
    method: 'POST',
    headers: { apikey: loadSettings().supabaseKey, Authorization: 'Bearer ' + s.access_token }
  }).catch(() => {});
}
