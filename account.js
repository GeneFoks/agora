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

// Google sign-in, by Google's own button and One Tap prompt. The browser gets a
// signed ID token and Supabase checks it, so no client secret exists anywhere.
// The client ID is public. Empty = the button stays hidden.
export const GOOGLE_CLIENT_ID = '795766479110-ctvm2it3rg9jl6914ne78uu2tdibqb2k.apps.googleusercontent.com';

function loadGoogle() {
  return new Promise((resolve, reject) => {
    if (window.google && window.google.accounts) { resolve(window.google.accounts.id); return; }
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve(window.google.accounts.id);
    s.onerror = () => reject(new Error('gsi'));
    document.head.appendChild(s);
  });
}

async function makeNonce() {
  const raw = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  return { raw, hashed: Array.from(new Uint8Array(sum), (b) => b.toString(16).padStart(2, '0')).join('') };
}

// Fill `box` with the Google button and show the "or" divider under it.
// A failure here only hides Google: email and password keep working.
export async function setupGoogle(box, divider, msgEl, next) {
  if (!box || !GOOGLE_CLIENT_ID || await currentUser()) return;
  if (!(await googleEnabled())) return;
  try {
    const [gid, nonce] = await Promise.all([loadGoogle(), makeNonce()]);
    let busy = false;
    gid.initialize({
      client_id: GOOGLE_CLIENT_ID,
      nonce: nonce.hashed,
      auto_select: false,
      callback: async ({ credential }) => {
        if (busy) return;
        busy = true;
        showMsg(msgEl, '');
        const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: credential, nonce: nonce.raw });
        busy = false;
        if (error) { showMsg(msgEl, authErrorText(error)); return; }
        location.replace(next);
      },
    });
    box.hidden = false;
    if (divider) divider.hidden = false;
    const draw = () => {
      box.textContent = '';
      gid.renderButton(box, {
        type: 'standard', theme: 'outline', size: 'large', text: 'continue_with', shape: 'rectangular',
        logo_alignment: 'center', width: Math.min(400, Math.max(200, box.clientWidth)), locale: lang(),
      });
    };
    draw();
    document.addEventListener('agora:lang', draw);
    gid.prompt();
  } catch (_) {
    box.hidden = true;
    if (divider) divider.hidden = true;
  }
}
