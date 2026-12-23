// «Мой путь» — ступень, вклад, бэджи, доска дел, личное приглашение.
import { esc, t, pageTitle, requireMember } from './account.js';
import { rpc, osError, loadBooks, claimOnce, tf, N, day, today } from './os.js';

const root = document.getElementById('path');
let me = null, st = null, B = null, board = [], tg = null;
let msg = '', ok = '', busy = false;
let submitting = null;                       // id дела, которое сдаём
const draft = { kind: 'task', title: '', details: '', link: '', done_on: today() };

const kind = (k) => B.kinds.find((x) => x.key === k);
const bar = (have, need) => '<div class="os-bar"><i style="width:' + Math.min(100, need ? Math.round(have / need * 100) : 100) + '%"></i></div>';

function headHTML() {
  const cur = B.steps.find((s) => s.id === st.step);
  return '<div class="os-hero">' +
    '<div class="os-num">' + st.step + '</div>' +
    '<div><div class="an-note">' + esc(tf('os.step_n', { n: st.step, of: B.steps.length })) + '</div>' +
      '<h1>' + esc(N(cur)) + '</h1><p>' + esc(N(cur, 'about')) + '</p></div>' +
  '</div>' +
  '<ol class="os-ladder">' + B.steps.map((s) =>
    '<li class="' + (s.id < st.step ? 'done' : s.id === st.step ? 'now' : '') + '" title="' + esc(N(s, 'about')) + '"' +
      (s.id === st.step ? ' aria-current="step"' : '') + '><i>' + (s.id < st.step ? '✓' : s.id) + '</i><span>' + esc(N(s)) + '</span></li>').join('') + '</ol>' +
  '<div class="os-stats">' +
    '<div><b>' + st.points + '</b><span>' + esc(t('os.points')) + '</span></div>' +
    '<div><b>' + st.deeds + '</b><span>' + esc(t('os.deeds')) + '</span></div>' +
    '<div><b>' + st.invited + '</b><span>' + esc(t('os.invited')) + '</span></div>' +
  '</div>' +
  '<p class="an-note">' + esc(t('os.private')) + '</p>';
}

function nextHTML() {
  const n = B.steps.find((s) => s.id === st.step + 1);
  if (!n) return '';
  const row = (done, label, extra) => '<li class="' + (done ? 'done' : '') + '"><i>' + (done ? '✓' : '') + '</i><div>' + label + (extra || '') + '</div></li>';
  return '<section class="cab-section"><h2>' + esc(tf('os.next', { name: N(n) })) + '</h2>' +
    '<p class="os-about">' + esc(N(n, 'about')) + '</p><ul class="os-need">' +
    row(st.anketa, st.anketa ? esc(t('os.need.anketa')) : '<a href="/anketa">' + esc(t('os.need.anketa')) + ' →</a>') +
    (n.min_deeds ? row(st.deeds >= n.min_deeds, esc(tf('os.need.deeds', { k: Math.min(st.deeds, n.min_deeds), n: n.min_deeds })), bar(st.deeds, n.min_deeds)) : '') +
    (n.min_points ? row(st.points >= n.min_points, esc(tf('os.need.points', { k: Math.min(st.points, n.min_points), n: n.min_points })), bar(st.points, n.min_points)) : '') +
    (n.by_role === 'auto' ? '' : row(false, esc(t(st.ready ? 'os.need.org_ready' : 'os.need.org')))) +
    '</ul></section>';
}

function boardHTML() {
  const free = board.filter((b) => !b.mine);
  return '<section class="cab-section" id="board"><h2>' + esc(t('os.board')) + '</h2>' +
    (free.length ? free.map((b) => {
      const full = b.taken >= b.slots;
      const tr = B.tracks.find((x) => x.key === b.track);
      return '<div class="os-task"><div><b>' + esc(b.title) + '</b>' +
        (b.details ? '<p>' + esc(b.details).replace(/\n/g, '<br>') + '</p>' : '') +
        '<div class="an-note">' + [tr && esc(N(tr)), '+' + b.points, esc(tf('os.slots', { k: b.taken, n: b.slots })),
          b.due_on && esc(tf('os.due', { d: day(b.due_on) }))].filter(Boolean).join(' · ') + '</div></div>' +
        '<button type="button" class="btn btn-earth" data-act="take" data-id="' + b.id + '"' + (full ? ' disabled' : '') + '>' + esc(t(full ? 'os.full' : 'os.take')) + '</button></div>';
    }).join('') : '<p class="an-note">' + esc(t('os.board_empty')) + '</p>') + '</section>';
}

function reportHTML() {
  const k = kind(draft.kind);
  return '<section class="cab-section" id="report"><h2>' + esc(t('os.report')) + '</h2>' +
    '<p class="os-about">' + esc(t('os.report_lead')) + '</p>' +
    '<form id="repForm" class="os-form" novalidate>' +
      '<label><span>' + esc(t('os.f.kind')) + '</span><select class="an-input" name="kind">' +
        B.kinds.filter((x) => x.self_report).map((x) => '<option value="' + x.key + '"' + (x.key === draft.kind ? ' selected' : '') + '>' +
          esc(N(x)) + (x.points ? ' · +' + x.points : '') + '</option>').join('') + '</select></label>' +
      (draft.kind === 'support' ? '<p class="an-note">' + esc(t('os.support_note')) + '</p>' : '') +
      '<label><span>' + esc(t('os.f.title')) + '</span><input class="an-input" name="title" maxlength="160" value="' + esc(draft.title) + '"></label>' +
      '<label><span>' + esc(t(k.needs_link ? 'os.f.link_req' : 'os.f.link')) + '</span><input class="an-input" name="link" type="url" maxlength="500" placeholder="https://" value="' + esc(draft.link) + '"></label>' +
      '<label><span>' + esc(t('os.f.details')) + '</span><textarea class="an-input" name="details" rows="2" maxlength="2000">' + esc(draft.details) + '</textarea></label>' +
      '<label><span>' + esc(t('os.f.date')) + '</span><input class="an-input" name="done_on" type="date" max="' + today() + '" value="' + esc(draft.done_on) + '"></label>' +
      '<button type="submit" class="btn btn-earth">' + esc(t('os.f.send')) + '</button>' +
    '</form></section>';
}

function badgesHTML() {
  return '<section class="cab-section"><h2>' + esc(t('os.badges')) + '</h2><div class="os-badges">' +
    B.badges.map((b) => {
      const count = (st.badges.find((x) => x.key === b.key) || {}).count || 0;
      const lvl = b.tiers.filter((x) => count >= x).length;
      const next = b.tiers[lvl];
      return '<div class="os-badge' + (lvl ? ' on' : '') + '">' +
        '<div class="os-medal">' + (lvl ? (b.tiers.length > 1 ? 'I'.repeat(lvl) : '✓') : '') + '</div>' +
        '<b>' + esc(N(b)) + '</b><span>' + esc(N(b, 'hint')) + '</span>' +
        (next ? '<em>' + count + ' / ' + next + '</em>' : '<em>' + esc(t('os.badge_max')) + '</em>') + '</div>';
    }).join('') + '</div></section>';
}

function deedsHTML() {
  return '<section class="cab-section" id="deeds"><h2>' + esc(t('os.my_deeds')) + '</h2>' +
    (st.contributions.length ? '<ul class="os-list">' + st.contributions.map((c) => {
      const k = kind(c.kind);
      const canSubmit = c.status === 'taken' || (c.status === 'declined' && c.origin === 'self');
      const label = c.origin === 'auto' && c.kind !== 'event' ? N(k) : c.title;
      return '<li class="' + c.status + '"><div><b>' + esc(label) + '</b>' +
          (c.link ? ' <a href="' + esc(c.link) + '" target="_blank" rel="noopener">' + esc(t('os.link')) + ' ↗</a>' : '') +
          '<div class="an-note">' + esc([label !== N(k) && N(k), day(c.done_on)].filter(Boolean).join(' · ')) + '</div>' +
          (c.review_note ? '<p class="os-rnote">' + esc(tf('os.review_note', { text: c.review_note })) + '</p>' : '') +
          (submitting === c.id ? '<form class="os-form os-submit" data-id="' + c.id + '"><textarea class="an-input" name="details" rows="2" maxlength="2000" placeholder="' + esc(t('os.submit_ph')) + '">' + esc(c.details || '') + '</textarea>' +
            '<input class="an-input" name="link" type="url" maxlength="500" placeholder="https://" value="' + esc(c.link || '') + '">' +
            '<button type="submit" class="btn btn-earth">' + esc(t('os.f.send')) + '</button></form>' : '') +
        '</div><div class="os-side"><span class="os-tag ' + c.status + '">' + esc(c.status === 'confirmed' ? (c.points ? '+' + c.points : '✓') : t('os.st.' + c.status)) + '</span>' +
          (canSubmit && submitting !== c.id ? '<button type="button" class="auth-link" data-act="submit-open" data-id="' + c.id + '">' + esc(t(c.status === 'taken' ? 'os.done' : 'os.again')) + '</button>' : '') +
          (c.origin === 'self' && (c.status === 'taken' || c.status === 'pending') ? '<button type="button" class="auth-link cab-danger" data-act="drop" data-id="' + c.id + '">' + esc(t('os.drop')) + '</button>' : '') +
        '</div></li>';
    }).join('') + '</ul>' : '<p class="an-note">' + esc(t('os.my_empty')) + '</p>') + '</section>';
}

const inviteUrl = () => 'https://agorafundation.com/join?ref=' + st.ref_code;
function inviteHTML() {
  return '<section class="cab-section" id="invite"><h2>' + esc(t('os.invite')) + '</h2>' +
    '<p class="os-about">' + esc(t('os.invite_lead')) + '</p>' +
    '<div class="os-copy"><input class="an-input" readonly value="' + esc(inviteUrl()) + '" aria-label="' + esc(t('os.invite')) + '">' +
    '<button type="button" class="btn btn-outline" data-act="copy">' + esc(t('os.copy')) + '</button></div></section>';
}

function telegramHTML() {
  if (!tg) return '';
  return '<section class="cab-section" id="telegram"><h2>' + esc(t('os.tg')) + '</h2>' +
    '<p class="os-about">' + esc(tg.linked ? tf('os.tg_on', { name: tg.username ? '@' + tg.username : 'Telegram' }) : t('os.tg_lead')) + '</p>' +
    (tg.linked ? '<button type="button" class="auth-link" data-act="tg-off">' + esc(t('os.tg_off')) + '</button>'
      : '<button type="button" class="btn btn-earth" data-act="tg-on">' + esc(t('os.tg_go')) + '</button>') + '</section>';
}

function profileHTML() {
  return '<section class="cab-section"><h2>' + esc(t('os.track')) + '</h2><p class="os-about">' + esc(t('os.track_lead')) + '</p>' +
    '<form id="profForm" class="os-form"><div class="os-tracks">' + B.tracks.map((x) =>
      '<label class="an-chip"><input type="radio" name="track" value="' + x.key + '"' + (st.track === x.key ? ' checked' : '') + '> ' + esc(N(x)) + '</label>').join('') + '</div>' +
    '<label><span>Telegram</span><input class="an-input" name="telegram" maxlength="64" placeholder="@username" value="' + esc(st.telegram ? '@' + st.telegram : '') + '"></label>' +
    '<button type="submit" class="btn btn-outline">' + esc(t('os.save')) + '</button></form></section>';
}

function render() {
  if (!st) return;
  const y = window.scrollY;
  root.innerHTML = '<div class="section-label">' + esc(t('os.title')) + '</div>' + headHTML() +
    '<div class="auth-msg' + (msg ? ' show error' : ok ? ' show ok' : '') + '" id="osMsg" role="status" style="margin-top:16px">' + esc(msg || ok) + '</div>' +
    nextHTML() + telegramHTML() + boardHTML() + reportHTML() + deedsHTML() + badgesHTML() + inviteHTML() + profileHTML() +
    '<div class="os-foot"><a class="btn btn-outline" href="/cabinet">' + esc(t('os.to_cabinet')) + '</a>' +
    (me.role !== 'member' ? '<a class="btn btn-outline" href="/members?tab=deeds">' + esc(t('os.to_org')) + '</a>' : '') + '</div>';
  window.scrollTo({ top: y, behavior: 'instant' });
}

async function reload() {
  [st, board, tg] = await Promise.all([rpc('agora_os_me'), rpc('agora_os_board'), rpc('agora_tg_status').catch(() => null)]);
  board = board || [];
}

async function run(fn, done) {
  if (busy) return;
  busy = true; msg = ''; ok = '';
  try { await fn(); await reload(); ok = done ? t(done) : ''; } catch (err) { msg = osError(err); }
  busy = false;
  render();
  if (msg || ok) document.getElementById('osMsg').scrollIntoView({ block: 'center', behavior: 'smooth' });
}

root.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const id = el.dataset.id;
  switch (el.dataset.act) {
    case 'take': run(() => rpc('agora_os_take', { p_task: id }), 'os.ok.taken'); break;
    case 'drop': run(() => rpc('agora_os_drop', { p_id: id })); break;
    case 'tg-on':
      el.disabled = true;
      rpc('agora_tg_link').then((r) => { el.disabled = false; location.href = r.url; }, (err) => { msg = osError(err); render(); });
      break;
    case 'tg-off': run(() => rpc('agora_tg_unlink')); break;
    case 'submit-open': submitting = id; render(); break;
    case 'copy':
      navigator.clipboard.writeText(inviteUrl()).then(() => { el.textContent = t('os.copied'); },
        () => { root.querySelector('.os-copy input').select(); });
      break;
  }
});

root.addEventListener('input', (e) => {
  if (e.target.form && e.target.form.id === 'repForm') draft[e.target.name] = e.target.value;
});
root.addEventListener('change', (e) => {
  if (e.target.name === 'kind' && e.target.form.id === 'repForm') { draft.kind = e.target.value; render(); }
});

root.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'repForm') {
    run(async () => {
      await rpc('agora_os_report', { p_kind: draft.kind, p_title: draft.title, p_details: draft.details || null,
        p_link: draft.link || null, p_done_on: draft.done_on || null });
      Object.assign(draft, { title: '', details: '', link: '', done_on: today() });
    }, 'os.ok.sent');
  } else if (f.id === 'profForm') {
    const track = f.querySelector('[name=track]:checked');
    run(() => rpc('agora_os_set_profile', { p_track: track ? track.value : null, p_telegram: f.telegram.value }), 'os.ok.saved');
  } else if (f.classList.contains('os-submit')) {
    run(async () => {
      await rpc('agora_os_submit', { p_id: f.dataset.id, p_details: f.details.value || null, p_link: f.link.value || null });
      submitting = null;
    }, 'os.ok.sent');
  }
});

// Вернулся из Telegram — показать, что подключено.
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !tg || tg.linked) return;
  try { const s = await rpc('agora_tg_status'); if (s.linked) { tg = s; render(); } } catch (err) { /* не страшно */ }
});

document.addEventListener('agora:lang', render);

pageTitle('os.title');
try {
  me = await requireMember();
  if (me) {
    await claimOnce(me.id);
    B = await loadBooks();
    await reload();
    render();
    if (location.hash) { const el = document.getElementById(location.hash.slice(1)); if (el) el.scrollIntoView({ block: 'start', behavior: 'instant' }); }
  }
} catch (err) {
  root.innerHTML = '<div class="auth-msg show error">' + esc(osError(err)) + '</div>';
}
