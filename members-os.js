// Панель организатора Agora OS: вклад на подтверждение, люди на пути, доска дел.
// Вкладки страницы /members (members.js вызывает renderOs).
import { esc, t } from './account.js';
import { rpc, osError, loadBooks, tf, N, day } from './os.js';
import { supabase } from './supabaseClient.js';

export const OS_VIEWS = ['path', 'deeds', 'board'];

let B = null, status = 'pending', queue = [], people = [], tasks = [], srcFilter = '', stageFilter = '';
let msg = '', ok = '';
let edit = null;            // дело в форме: null → новое
let addFor = null;          // кому отмечаем вклад
let apps = [], tg = null;

const who = (r) => (r.name ? esc(r.name) : '<i class="an-note">' + esc(t('mem.hidden')) + '</i>');
const note = () => (msg ? '<div class="auth-msg show error">' + esc(msg) + '</div>' : ok ? '<div class="auth-msg show ok">' + esc(ok) + '</div>' : '');
const srcName = (s) => { const k = 'os.src.' + s; const v = t(k); return v === k ? s : v; };
const srcOf = (p) => p.src || p.heard || (p.invited_by_name ? 'friend' : 'unknown');

// ─── Вклад ──────────────────────────────────────────────────────────────────
function deedsHTML(me) {
  return '<div class="an-segs" style="margin:6px 0 16px">' + ['pending', 'taken', 'confirmed', 'declined'].map((s) =>
      '<button type="button" class="an-seg' + (status === s ? ' on' : '') + '" data-os="status" data-v="' + s + '">' + esc(t('os.q.' + s)) + '</button>').join('') + '</div>' +
    (queue.length ? queue.map((c) => {
      const k = B.kinds.find((x) => x.key === c.kind);
      const own = c.user_id === me.id;
      return '<div class="app-card"><div class="app-head"><div><b>' + who(c) + '</b> · ' + esc(c.title) +
          '<div class="an-note">' + esc(N(k)) + ' · ' + esc(day(c.done_on)) + ' · +' + (c.status === 'confirmed' ? c.points : c.would_give) + '</div></div></div>' +
        (c.details ? '<p class="os-about" style="margin:10px 0 0">' + esc(c.details).replace(/\n/g, '<br>') + '</p>' : '') +
        (c.link ? '<p style="margin:8px 0 0;overflow-wrap:anywhere"><a href="' + esc(c.link) + '" target="_blank" rel="noopener" style="color:var(--earth)">' + esc(c.link) + ' ↗</a></p>' : '') +
        (c.review_note && c.status !== 'pending' ? '<p class="os-rnote">' + esc(c.review_note) + '</p>' : '') +
        (own ? '<p class="an-note" style="margin-top:10px">' + esc(t('os.q.own')) + '</p>' : c.status === 'taken' ? '' :
          '<div class="os-review"><input class="an-input" maxlength="500" data-rnote="' + c.id + '" placeholder="' + esc(t('os.q.note_ph')) + '">' +
          (c.status !== 'confirmed' ? '<button type="button" class="btn btn-earth" data-os="ok" data-id="' + c.id + '">' + esc(t('os.q.ok')) + '</button>' : '') +
          (c.status !== 'declined' ? '<button type="button" class="btn btn-outline" data-os="no" data-id="' + c.id + '">' + esc(t('os.q.no')) + '</button>' : '') + '</div>') +
      '</div>';
    }).join('') : '<p class="an-note">' + esc(t('os.q.empty')) + '</p>');
}

// ─── Люди и воронка ─────────────────────────────────────────────────────────
const STAGES = [
  ['account', () => true], ['anketa', (p) => p.anketa], ['first', (p) => p.deeds > 0],
  ['active', (p) => p.deeds >= 3], ['lead', (p) => p.step >= 3],
];
function peopleHTML(me) {
  const src = [...new Set(people.map(srcOf))].sort();
  const inSrc = people.filter((p) => !srcFilter || srcOf(p) === srcFilter);
  const noAcc = apps.filter((a) => !a.user_id).length;
  const max = Math.max(1, inSrc.length, apps.length);
  const fRow = (label, n, key) => '<button type="button" class="os-frow' + (key && stageFilter === key ? ' on' : '') + '"' + (key ? ' data-os="stage" data-v="' + key + '"' : ' disabled') + '>' +
    '<span>' + esc(label) + '</span><div class="os-bar"><i style="width:' + Math.round(n / max * 100) + '%"></i></div><b>' + n + '</b></button>';
  const stage = STAGES.find((s) => s[0] === stageFilter);
  const list = inSrc.filter((p) => !stage || stage[1](p));
  return '<div class="os-funnel">' + (srcFilter ? '' : fRow(t('os.fn.apps'), apps.length)) + STAGES.map(([k, f]) => fRow(t('os.fn.' + k), inSrc.filter(f).length, k)).join('') + '</div>' +
    (noAcc && !srcFilter ? '<p class="an-note">' + esc(tf('os.fn.no_account', { n: noAcc })) + ' <button type="button" class="auth-link" data-act="tab" data-v="apps">' + esc(t('os.fn.open_apps')) + '</button></p>' : '') +
    (tg && !srcFilter ? '<p class="an-note">' + esc(tf('os.fn.tg', { s: tg.started, l: tg.linked })) + '</p>' : '') +
    '<label class="mem-f" style="max-width:260px;margin:18px 0"><span>' + esc(t('os.fn.source')) + '</span><select class="an-input" data-os="src"><option value="">' + esc(t('mem.f.any')) + '</option>' +
      src.map((s) => '<option value="' + esc(s) + '"' + (s === srcFilter ? ' selected' : '') + '>' + esc(srcName(s)) + ' (' + people.filter((p) => srcOf(p) === s).length + ')</option>').join('') + '</select></label>' +
    (list.length ? list.map((p) => {
      const canSet = me.role === 'admin' || (p.user_id !== me.id && p.step <= 4);
      const opts = B.steps.filter((s) => me.role === 'admin' || s.by_role !== 'admin' || s.id === p.step);
      return '<div class="app-card"><div class="app-head"><div><b>' + who(p) + '</b>' +
          (p.telegram ? ' <a href="https://t.me/' + esc(p.telegram) + '" target="_blank" rel="noopener" style="color:var(--earth)">@' + esc(p.telegram) + '</a>' : '') +
          (p.ready ? ' <span class="cab-badge sys">' + esc(t('os.p.ready')) + '</span>' : '') +
          '<div class="an-note">' + esc([tf('os.p.since', { d: day(p.joined_at) }), srcName(srcOf(p)),
            p.invited_by_name && tf('os.p.by', { name: p.invited_by_name }), N(B.tracks.find((x) => x.key === p.track))].filter(Boolean).join(' · ')) + '</div>' +
          '<div class="an-note">' + esc([tf('os.p.points', { n: p.points }), tf('os.p.deeds', { n: p.deeds }),
            p.waiting && tf('os.p.waiting', { n: p.waiting }), t(p.anketa ? 'os.p.anketa' : 'os.p.no_anketa')].filter(Boolean).join(' · ')) + '</div></div>' +
        '<select class="an-input app-status" data-os="step" data-id="' + p.user_id + '" aria-label="' + esc(t('os.p.step')) + '"' + (canSet ? '' : ' disabled') + '>' +
          opts.map((s) => '<option value="' + s.id + '"' + (s.id === p.step ? ' selected' : '') + '>' + s.id + ' · ' + esc(N(s)) + '</option>').join('') + '</select></div>' +
        (p.user_id === me.id ? '' : addFor === p.user_id
          ? '<form class="os-review" data-osform="add" data-id="' + p.user_id + '"><select class="an-input" name="kind">' + B.kinds.filter((x) => x.self_report).map((x) => '<option value="' + x.key + '">' + esc(N(x)) + '</option>').join('') + '</select>' +
            '<input class="an-input" name="title" maxlength="160" placeholder="' + esc(t('os.p.what')) + '"><button type="submit" class="btn btn-earth">' + esc(t('os.p.add_go')) + '</button></form>'
          : '<button type="button" class="auth-link" style="margin-top:10px" data-os="add" data-id="' + p.user_id + '">' + esc(t('os.p.add')) + '</button>') +
      '</div>';
    }).join('') : '<p class="an-note">' + esc(t('mem.empty')) + '</p>');
}

// ─── Доска дел ──────────────────────────────────────────────────────────────
function boardHTML() {
  const e = edit || {};
  return '<form class="os-form" data-osform="task"><h2 class="os-h">' + esc(t(e.id ? 'os.t.edit' : 'os.t.new')) + '</h2>' +
      '<label><span>' + esc(t('os.t.title')) + '</span><input class="an-input" name="title" maxlength="160" value="' + esc(e.title || '') + '"></label>' +
      '<label><span>' + esc(t('os.t.details')) + '</span><textarea class="an-input" name="details" rows="3" maxlength="3000">' + esc(e.details || '') + '</textarea></label>' +
      '<div class="os-grid"><label><span>' + esc(t('os.track')) + '</span><select class="an-input" name="track"><option value="">—</option>' +
        B.tracks.map((x) => '<option value="' + x.key + '"' + (e.track === x.key ? ' selected' : '') + '>' + esc(N(x)) + '</option>').join('') + '</select></label>' +
      '<label><span>' + esc(t('os.points')) + '</span><input class="an-input" name="points" type="number" min="0" max="1000" value="' + (e.points == null ? 30 : e.points) + '"></label>' +
      '<label><span>' + esc(t('os.t.slots')) + '</span><input class="an-input" name="slots" type="number" min="1" max="500" value="' + (e.slots || 1) + '"></label>' +
      '<label><span>' + esc(t('os.t.due')) + '</span><input class="an-input" name="due" type="date" value="' + esc(e.due_on || '') + '"></label></div>' +
      '<div class="os-foot" style="margin-top:4px"><button type="submit" class="btn btn-earth">' + esc(t(e.id ? 'os.save' : 'os.t.create')) + '</button>' +
      (e.id ? '<button type="button" class="auth-link" data-os="edit-cancel">' + esc(t('cab.del.cancel')) + '</button>' : '') + '</div></form>' +
    '<h2 class="os-h" style="margin-top:34px">' + esc(t('os.t.all')) + '</h2>' +
    (tasks.length ? tasks.map((x) => '<div class="os-task' + (x.status === 'closed' ? ' off' : '') + '"><div><b>' + esc(x.title) + '</b>' +
        '<div class="an-note">' + esc([N(B.tracks.find((y) => y.key === x.track)), '+' + x.points, tf('os.t.n', { n: x.slots }), x.due_on && tf('os.due', { d: day(x.due_on) }), x.status === 'closed' && t('os.t.closed')].filter(Boolean).join(' · ')) + '</div></div>' +
        '<div class="os-side"><button type="button" class="auth-link" data-os="edit" data-id="' + x.id + '">' + esc(t('cab.edit')) + '</button>' +
        '<button type="button" class="auth-link" data-os="toggle-task" data-id="' + x.id + '">' + esc(t(x.status === 'open' ? 'os.t.close' : 'os.t.open')) + '</button></div></div>').join('')
      : '<p class="an-note">' + esc(t('os.t.empty')) + '</p>');
}

const saveTask = (x, st) => rpc('agora_os_task_save', { p_id: x.id || null, p_title: x.title, p_details: x.details || null, p_track: x.track || null,
  p_points: Number(x.points), p_slots: Number(x.slots), p_due: x.due_on || null, p_status: st || null });

async function load(view) {
  B = await loadBooks();
  if (view === 'deeds') queue = await rpc('agora_os_queue', { p_status: status }) || [];
  if (view === 'path') [people, tg] = await Promise.all([rpc('agora_os_people').then((r) => r || []), rpc('agora_os_tg_stats').catch(() => null)]);
  if (view === 'board') {
    const { data, error } = await supabase.from('os_tasks').select('*').order('created_at', { ascending: false });
    if (error) throw error;
    tasks = data || [];
  }
}

let turn = 0;
export async function renderOs(view, box, me, applications) {
  apps = applications;
  const my = ++turn;
  const draw = () => { box.innerHTML = note() + (view === 'deeds' ? deedsHTML(me) : view === 'path' ? peopleHTML(me) : boardHTML()); };
  const refresh = async () => {
    try { await load(view); } catch (err) { if (my === turn) box.innerHTML = '<div class="auth-msg show error">' + esc(osError(err)) + '</div>'; return; }
    if (my === turn) draw();   // вкладку могли сменить, пока грузилось
  };
  const act = async (fn, done) => {
    msg = ''; ok = '';
    try { await fn(); ok = done ? t(done) : ''; } catch (err) { msg = osError(err); }
    await refresh();
    msg = ''; ok = '';
  };
  box.addEventListener('click', (e) => {
    const el = e.target.closest('[data-os]');
    if (!el || el.tagName === 'SELECT') return;
    const id = el.dataset.id, a = el.dataset.os;
    if (a === 'status') { status = el.dataset.v; refresh(); }
    else if (a === 'ok' || a === 'no') {
      const text = box.querySelector('[data-rnote="' + id + '"]').value.trim();
      box.querySelectorAll('[data-os="ok"],[data-os="no"]').forEach((b) => { b.disabled = true; });
      act(() => rpc('agora_os_review', { p_id: id, p_ok: a === 'ok', p_note: text || null }), a === 'ok' ? 'os.q.ok_done' : 'os.q.no_done');
    } else if (a === 'stage') { stageFilter = stageFilter === el.dataset.v ? '' : el.dataset.v; draw(); }
    else if (a === 'add') { addFor = id; draw(); box.querySelector('[data-osform="add"] [name=title]').focus(); }
    else if (a === 'edit') { edit = tasks.find((x) => x.id === id); draw(); box.scrollIntoView({ block: 'start' }); }
    else if (a === 'edit-cancel') { edit = null; draw(); }
    else if (a === 'toggle-task') { const x = tasks.find((y) => y.id === id); act(() => saveTask(x, x.status === 'open' ? 'closed' : 'open')); }
  });
  box.addEventListener('change', (e) => {
    const a = e.target.dataset.os;
    if (a === 'src') { srcFilter = e.target.value; draw(); }
    if (a === 'step') act(() => rpc('agora_os_set_step', { p_user: e.target.dataset.id, p_step: Number(e.target.value) }), 'os.p.step_saved');
  });
  box.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.dataset.osform === 'add') {
      act(async () => { await rpc('agora_os_add_for', { p_user: f.dataset.id, p_kind: f.kind.value, p_title: f.title.value }); addFor = null; }, 'os.p.added');
    } else {
      const v = (n) => f.elements[n].value;
      act(async () => {
        // держим введённое в edit: при ошибке форма не обнулится
        edit = { id: edit && edit.id, title: v('title'), details: v('details'), track: v('track'), points: v('points'), slots: v('slots'), due_on: v('due') };
        await saveTask(edit);
        edit = null;
      }, 'os.t.saved');
    }
  });
  box.innerHTML = '<p class="an-note">' + esc(t('acc.loading')) + '</p>';
  await refresh();
}
