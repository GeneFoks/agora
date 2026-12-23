// Shared helpers for the account pages (ES module).
import { supabase, SUPABASE_URL, SUPABASE_KEY } from './supabaseClient.js';

export { supabase };

// Bump when the consent text changes in a meaningful way.
export const CONSENT_VERSION = '2026-12-v2';

export const t = (k) => (window.AgoraI18n ? window.AgoraI18n.t(k) : k);
export const lang = () => (window.AgoraI18n ? window.AgoraI18n.getLang() : 'ru');

export function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Set <title> from a key and keep it in sync with the language switch.
export function pageTitle(key) {
  const set = () => { document.title = t(key) + ' · AGORA'; };
  set();
  document.addEventListener('agora:lang', set);
}

// Only allow same-site relative paths in ?next= (no open redirects).
export function nextPath(fallback = '/cabinet') {
  const n = new URLSearchParams(location.search).get('next');
  return n && n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/\\') ? n : fallback;
}

export function authErrorText(err) {
  if (!err) return '';
  const m = String(err.message || err).toLowerCase();
  if (m.includes('invalid login credentials')) return t('acc.err.invalid');
  if (m.includes('email not confirmed')) return t('acc.err.not_confirmed');
  if (m.includes('signups not allowed') || m.includes('signup is disabled') || m.includes('signups are disabled')) return t('acc.err.disabled');
  if (m.includes('already registered') || m.includes('already been registered')) return t('acc.err.exists');
  if (m.includes('password should be') || m.includes('weak password')) return t('acc.err.weak');
  if (m.includes('unable to validate email') || m.includes('invalid format') || m.includes('email address') && m.includes('invalid')) return t('acc.err.email');
  if (m.includes('rate limit') || m.includes('too many') || err.status === 429) return t('acc.err.rate');
  if (m.includes('failed to fetch') || m.includes('network')) return t('acc.err.network');
  return t('acc.err.generic');
}

// Show a message box: kind = 'error' | 'ok'.
export function showMsg(el, text, kind = 'error') {
  if (!el) return;
  el.textContent = text || '';
  el.className = 'auth-msg' + (text ? ' show ' + kind : '');
}

// Is the Google provider switched on in Supabase? (Hides the button until it is.)
export async function googleEnabled() {
  try {
    const r = await fetch(SUPABASE_URL + '/auth/v1/settings', { headers: { apikey: SUPABASE_KEY } });
    if (!r.ok) return false;
    const j = await r.json();
    return !!(j.external && j.external.google);
  } catch (_) {
    return false;
  }
}

export async function currentUser() {
  const { data } = await supabase.auth.getSession();
  return data.session ? data.session.user : null;
}

// Own profile incl. email, role and consent (server function agora_me()).
export async function loadMe() {
  const { data, error } = await supabase.rpc('agora_me');
  if (error) throw error;
  return data;
}

// Gate for member-only pages: signed in → consent given → returns profile.
export async function requireMember() {
  const user = await currentUser();
  const here = location.pathname + location.search;
  if (!user) {
    location.replace('/login?next=' + encodeURIComponent(here));
    return null;
  }
  const me = await loadMe();
  if (!me || !me.consent_at) {
    location.replace('/consent?next=' + encodeURIComponent(here));
    return null;
  }
  return me;
}

// Google sign-in without a client secret. The button sends the whole page to
// Google and back to /login with a signed ID token in the URL fragment;
// Supabase checks the token. No popup: in-app browsers (Telegram on iPhone)
// cannot return an answer from one and stay on a blank page.
// On computers Google's One Tap prompt is offered as well.
export const GOOGLE_CLIENT_ID = '795766479110-ctvm2it3rg9jl6914ne78uu2tdibqb2k.apps.googleusercontent.com';
const GOOGLE_KEY = 'agora_google';

const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
async function makeNonce() {
  const raw = hex(crypto.getRandomValues(new Uint8Array(24)));
  return { raw, hashed: hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))) };
}

async function goToGoogle(next) {
  const nonce = await makeNonce();
  const state = hex(crypto.getRandomValues(new Uint8Array(16)));
  sessionStorage.setItem(GOOGLE_KEY, JSON.stringify({ state, nonce: nonce.raw, next }));
  location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: location.origin + '/login',
    response_type: 'id_token',
    scope: 'openid email profile',
    nonce: nonce.hashed,
    state,
    prompt: 'select_account',
    hl: lang(),
  });
}

// On /login: finish a sign-in that has just come back from Google.
// Returns true when the page is about to move on.
export async function finishGoogle(msgEl) {
  const p = new URLSearchParams(location.hash.slice(1));
  const token = p.get('id_token');
  if (!token) return false;
  history.replaceState(null, '', location.pathname + location.search);
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(GOOGLE_KEY)); sessionStorage.removeItem(GOOGLE_KEY); } catch (_) { /* below */ }
  // The answer must belong to a sign-in started in this very tab.
  if (!saved || saved.state !== p.get('state')) { showMsg(msgEl, t('acc.err.google')); return false; }
  const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token, nonce: saved.nonce });
  if (error) { showMsg(msgEl, authErrorText(error)); return false; }
  location.replace(saved.next || '/cabinet');
  return true;
}

function loadGoogle() {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve(window.google.accounts.id);
    s.onerror = () => reject(new Error('gsi'));
    document.head.appendChild(s);
  });
}

async function oneTap(msgEl, next) {
  const [gid, nonce] = await Promise.all([loadGoogle(), makeNonce()]);
  gid.initialize({
    client_id: GOOGLE_CLIENT_ID,
    nonce: nonce.hashed,
    auto_select: false,
    callback: async ({ credential }) => {
      const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: credential, nonce: nonce.raw });
      if (error) { showMsg(msgEl, authErrorText(error)); return; }
      location.replace(next);
    },
  });
  gid.prompt();
}

// Show the "Continue with Google" button and the "or" divider under it.
export async function setupGoogle(btn, divider, msgEl, next) {
  if (!btn || await currentUser() || !(await googleEnabled())) return;
  // Google refuses to open inside these apps' own browsers.
  if (/Instagram|FBAN|FBAV|musical_ly|TikTok|BytedanceWebview/i.test(navigator.userAgent)) {
    showMsg(msgEl, t('acc.google.inapp'), 'ok');
    return;
  }
  btn.hidden = false;
  if (divider) divider.hidden = false;
  btn.addEventListener('click', () => {
    btn.disabled = true;
    goToGoogle(next).catch(() => { btn.disabled = false; showMsg(msgEl, t('acc.err.generic')); });
  });
  // Back button from Google restores the page with a dead button otherwise.
  window.addEventListener('pageshow', () => { btn.disabled = false; });
  if (!/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) && !(navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent))) {
    oneTap(msgEl, next).catch(() => {});
  }
}
