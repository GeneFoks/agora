// Agora OS — общее для «Мой путь», кабинета и панели организатора.
// База: db/015_agora_os.sql. Очки и ступени считает база, здесь только показ.
import { supabase, t, lang, authErrorText } from './account.js';

export const tf = (key, vars) => t(key).replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? vars[k] : ''));
export const N = (row, f = 'name') => (row ? (lang() === 'en' && row[f + '_en']) || row[f + '_ru'] || '' : '');
export const day = (d) => new Date(String(d).length === 10 ? d + 'T12:00:00' : d)
  .toLocaleDateString(lang() === 'en' ? 'en-US' : 'ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
// Сегодня по часам человека, а не по UTC.
export const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

export async function rpc(name, args) {
  const { data, error } = await supabase.rpc(name, args || {});
  if (error) throw error;
  return data;
}

export function osError(err) {
  const m = String((err && err.message) || '').match(/os_[a-z_]+/);
  const key = m && 'os.err.' + m[0];
  const text = key && t(key);
  return text && text !== key ? text : authErrorText(err);
}

let books = null;
export async function loadBooks() {
  if (books) return books;
  const get = async (table, order) => {
    const { data, error } = await supabase.from(table).select('*').order(order);
    if (error) throw error;
    return data || [];
  };
  const [steps, kinds, badges, tracks] = await Promise.all([
    get('os_steps', 'id'), get('os_kinds', 'ord'), get('os_badges', 'ord'), get('os_tracks', 'ord')]);
  books = { steps, kinds, badges, tracks };
  return books;
}

// Один раз на аккаунт: откуда пришёл и кто пригласил (метки ставит shared.js).
export async function claimOnce(uid) {
  const flag = 'agora_os_claimed_' + uid;
  let src = null, ref = null;
  try {
    if (localStorage.getItem(flag)) return;
    src = localStorage.getItem('agora_src'); ref = localStorage.getItem('agora_ref');
  } catch (_) {}
  await rpc('agora_os_claim', { p_src: src, p_ref: ref });
  try { localStorage.setItem(flag, '1'); } catch (_) {}
}
