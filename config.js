// Gemeinsame Einstellungen. Eigene Werte (settings.html) liegen im localStorage dieses Browsers.
const DEFAULTS = {
  supabaseUrl: 'https://vspxbqjavwdfbkxoncld.supabase.co',
  supabaseKey: 'sb_publishable_wyKZ5Kvf-lKzaqS8iCIebA_RYJ8-6Xl',
  braveKey: '',
  kinopoiskKey: ''
};
const STORAGE_KEY = 'kino.settings';

function loadSettings() {
  let own = {};
  try { own = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; } catch (e) {}
  return {
    supabaseUrl: own.supabaseUrl || DEFAULTS.supabaseUrl,
    supabaseKey: own.supabaseKey || DEFAULTS.supabaseKey,
    braveKey: own.braveKey || '',
    kinopoiskKey: own.kinopoiskKey || ''
  };
}

// Header für die Edge Function: Brave-Key nur mitschicken, wenn einer eingetragen ist
function braveHeaders(key) {
  return key ? { 'x-brave-key': key } : {};
}
