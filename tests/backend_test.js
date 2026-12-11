// Offline check of the member-survey backend against fake Google services.
// Usage: node tests/backend_test.js <path to koda-coaching/apps-script> [--print]
// Loads MemberSurvey.js only, runs a few submissions, checks what lands in each tab, and checks
// that the option lists in index.html match the lists the Summary tab counts.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const scriptDir = process.argv[2];
const PRINT = process.argv.includes('--print');
if (!scriptDir) { console.error('Pass the apps-script folder.'); process.exit(2); }
const code = fs.readFileSync(path.join(scriptDir, 'MemberSurvey.js'), 'utf8');
const site = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

let failed = 0;
function ok(cond, msg) { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } }

/* ---------- fake Sheets ---------- */
function chain(target) { return new Proxy(target, { get: (t, k) => (k in t ? t[k] : () => chain(t)) }); }
class Sheet {
  constructor(name, id) { this.name = name; this.id = id; this.rows = []; this.maxRows = 1000; this.maxCols = 26; this.formats = {}; }
  cell(r, c) { return (this.rows[r - 1] || [])[c - 1]; }
  put(r, c, v) { while (this.rows.length < r) this.rows.push([]); this.rows[r - 1][c - 1] = v; }
  getRange(r, c, nr = 1, nc = 1) {
    if (r < 1 || c < 1 || r + nr - 1 > this.maxRows || c + nc - 1 > this.maxCols) throw new Error(`Range out of bounds on ${this.name}: ${r},${c},${nr},${nc}`);
    const sh = this;
    return chain({
      setValues(v) { if (v.length !== nr || v.some(x => x.length !== nc)) throw new Error('setValues size mismatch on ' + sh.name); v.forEach((row, i) => row.forEach((x, j) => sh.put(r + i, c + j, x))); return chain(this); },
      getValues() { const out = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) { const v = sh.cell(r + i, c + j); row.push(v === undefined ? '' : v); } out.push(row); } return out; },
      setValue(v) { sh.put(r, c, v); return chain(this); },
      setFormula(v) { sh.put(r, c, v); return chain(this); },
      setNumberFormat(f) { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) sh.formats[(r + i) + ',' + (c + j)] = f; return chain(this); }
    });
  }
  getLastRow() { for (let i = this.rows.length; i >= 1; i--) if ((this.rows[i - 1] || []).some(v => v !== '' && v !== undefined && v !== null)) return i; return 0; }
  getLastColumn() { return this.rows.reduce((m, row) => Math.max(m, row.reduce((a, v, j) => (v !== '' && v !== undefined ? j + 1 : a), 0)), 0); }
  getMaxRows() { return this.maxRows; }
  getMaxColumns() { return this.maxCols; }
  insertRowsAfter(after, n) { this.maxRows += n; return this; }
  insertColumnsAfter(after, n) { this.maxCols += n; return this; }
  deleteRow(i) { this.rows.splice(i - 1, 1); this.maxRows--; return this; }
  deleteRows(i, n) { if (n < 1 || i + n - 1 > this.maxRows) throw new Error('deleteRows out of bounds'); this.rows.splice(i - 1, n); this.maxRows -= n; return this; }
  deleteColumns(i, n) { if (n < 1 || i + n - 1 > this.maxCols) throw new Error('deleteColumns out of bounds'); this.rows.forEach(r => r.splice(i - 1, n)); this.maxCols -= n; return this; }
  appendRow(a) { const r = this.getLastRow() + 1; a.forEach((v, j) => this.put(r, j + 1, v)); return this; }
  setName(n) { this.name = n; return this; }
  getName() { return this.name; }
  getDataRange() {
    const sh = this;
    return { getDisplayValues() { const nr = sh.getLastRow(), nc = sh.getLastColumn(), out = []; for (let i = 1; i <= nr; i++) { const row = []; for (let j = 1; j <= nc; j++) { const v = sh.cell(i, j); row.push(v === undefined || v === null ? '' : String(v)); } out.push(row); } return out; } };
  }
  getSheetId() { return this.id; }
  clear() { this.rows = []; return this; }
  setFrozenRows() { return this; } setFrozenColumns() { return this; } setColumnWidth() { return this; }
}
class Book {
  constructor(title) { this.title = title; this.n = 1; this.sheets = [new Sheet('Sheet1', 0)]; }
  getSheetByName(n) { return this.sheets.find(s => s.name === n) || null; }
  insertSheet(name, idx) { const s = new Sheet(name, this.n++); this.sheets.splice(idx === undefined ? this.sheets.length : idx, 0, s); return s; }
  getSheets() { return this.sheets.slice(); }
  getId() { return 'BOOK1'; } getUrl() { return 'https://example.invalid/BOOK1'; }
}
const books = {}; const props = {}; let created = 0;
const sandbox = {
  SpreadsheetApp: {
    create(t) { created++; const b = new Book(t); books[b.getId()] = b; return b; },
    openById(id) { if (!books[id]) throw new Error('no such book'); return books[id]; },
    flush() {}
  },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = v; } }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  Utilities: {
    getUuid: () => 'uuid-' + Math.random().toString(36).slice(2),
    DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
    // Like Apps Script: an array of signed bytes.
    computeDigest: (alg, text) => Array.from(new Int8Array(require('crypto').createHash(alg).update(String(text), 'utf8').digest()))
  },
  ContentService: { createTextOutput: s => ({ setMimeType: () => s }), MimeType: { JSON: 'json' } },
  console
};
vm.createContext(sandbox);
vm.runInContext(code, sandbox, { filename: 'MemberSurvey.js' });
const run = src => vm.runInContext(src, sandbox);
const H = run('MSURVEY_HEADERS');

/* ---------- submissions ---------- */
console.log('Submissions');
const full = {
  action: 'memberSurvey', v: 1, rid: 'TEST-11111111-aaaa', anonymous: false, name: 'Test Member', email: 'member@example.com',
  satisfaction: 5, recommend: 9,
  areas: { programming: 5, coaching: 4, community: 5, classTimes: 3, equipment: 2, cleanliness: 4, communication: 3, value: 4, bogus: 9 },
  favorite: 'The people.', doesWell: '=SUM(1,2) the coaching', changeOne: '-more rowers',
  equipment: 'A second rig', facility: 'More fans by the rig.\nA second water fountain.',
  aspects: ['Motivation and energy', 'Other: bringing snacks'], topCoaches: ['Riley McNamara', 'Greg Strootman', 'Kevin Schuetz', 'A', 'B', 'C'],
  topCoachesWhy: 'They know my name.',
  improve: [{ coach: 'Casey Skram', note: 'Start on time.' }, { coach: 'Dani Sakala', note: '' }, { coach: 'Casey Skram', note: 'dupe' }],
  programs: [
    { program: 'CrossFit', slots: ['Mon 4:30 PM', 'Mon 4:30 PM', 'Tue 4:30 PM', 'Sun 7:30 PM', 'Mon 4:45 PM', 'Sat 5:00 AM', 'Fri 7:00 PM', 'Fri 12:00 PM', 'Xyz 5:00 AM'] },
    { program: 'Gymnastics', slots: [] },
    { program: 'Other: Yoga', slots: ['Wed 12:30 PM'] }
  ],
  scheduleNotes: 'Longer open gym.', tenure: '1-2 years', attends: ['CrossFit', 'Open Gym'], anythingElse: 'Thanks!', src: 'email', hp: ''
};
const r1 = sandbox.memberSurvey_(full);
ok(r1.saved === true && r1.row === 2, 'full response saved on row 2');
ok(created === 1, 'one spreadsheet created');
const book = books.BOOK1;
ok(book.sheets.map(s => s.name).join('|') === 'Summary|Responses|Coach Feedback|Class Requests|Class Demand', 'tabs in order: ' + book.sheets.map(s => s.name).join(', '));
const resp = book.getSheetByName('Responses');
const get = (rowNum, header) => resp.cell(rowNum, H.indexOf(header) + 1);
ok(resp.rows[0].length === H.length && resp.rows[0].every((v, i) => v === H[i]), 'Responses header row has all ' + H.length + ' columns');
ok(H.length === 32 && H.indexOf('Facility Details') < 0, 'facility is one column now (32 columns, no Facility Details)');
ok(get(2, 'Facility Improvements') === 'More fans by the rig.\nA second water fountain.', 'facility short answer stored as typed');
ok(get(2, 'Name') === 'Test Member' && get(2, 'Sent As') === 'Signed', 'name kept, marked Signed');
ok(get(2, 'Overall Satisfaction (1-5)') === 5 && get(2, 'Recommend to a Friend (0-10)') === 9, 'ratings stored as numbers');
ok(get(2, 'Equipment') === 2 && get(2, 'Class Times') === 3 && get(2, 'Value') === 4, 'area ratings in their columns');
ok(get(2, 'Does Exceptionally Well') === "'=SUM(1,2) the coaching" && get(2, 'One Thing to Change') === "'-more rowers", 'formula-looking text is neutralised');
ok(get(2, 'Top Coaches') === 'Riley McNamara\nGreg Strootman\nKevin Schuetz\nA\nB', 'top coaches capped at 5');
ok(get(2, 'Coaches to Improve') === 'Casey Skram\nDani Sakala', 'improve list de-duplicated');
ok(get(2, 'Improvement Feedback') === 'Casey Skram: Start on time.', 'improvement feedback text');
ok(get(2, 'Programs Requested') === 'CrossFit\nGymnastics\nOther: Yoga', 'programs listed');
ok(get(2, 'Requested Days and Times') === 'CrossFit: Mon 4:30 PM, Tue 4:30 PM, Sat 5:00 AM, Fri 7:00 PM, Fri 12:00 PM\nGymnastics: no times picked\nOther: Yoga: Wed 12:30 PM',
  'bad or out-of-range slots dropped: ' + JSON.stringify(get(2, 'Requested Days and Times')));
ok(get(2, 'Response ID') === 'TEST-11111111-aaaa' && get(2, 'Source') === 'email', 'id and source stored');
const coach = book.getSheetByName('Coach Feedback');
ok(coach.getLastRow() === 1 + 5 + 2, 'Coach Feedback has 5 top + 2 improve rows');
ok(coach.cell(2, 3) === 'Top coach' && coach.cell(2, 4) === 'They know my name.' && coach.cell(7, 3) === 'Needs improvement' && coach.cell(7, 4) === 'Start on time.', 'coach rows carry type and comment');
const cls = book.getSheetByName('Class Requests');
ok(cls.getLastRow() === 1 + 5 + 1 + 1, 'Class Requests has 5 CrossFit + 1 Gymnastics (any) + 1 Other rows');
ok(cls.cell(7, 2) === 'Gymnastics' && cls.cell(7, 4) === 'Any time', 'program with no times recorded as Any time');
ok(cls.formats['2,4'] === '@' && cls.formats['8,3'] === '@', 'day and time cells forced to plain text');

const r2 = sandbox.memberSurvey_(full);
ok(r2.saved === true && r2.duplicate === true && resp.getLastRow() === 2 && coach.getLastRow() === 8, 'same id again is not stored twice');

const r3 = sandbox.memberSurvey_({ action: 'memberSurvey', rid: 'TEST-22222222-bbbb', anonymous: true, name: 'Should Not Appear', email: 'hide@example.com', satisfaction: '3' });
ok(r3.saved === true && r3.row === 3, 'anonymous minimal response saved');
ok(get(3, 'Name') === '' && get(3, 'Email') === '' && get(3, 'Sent As') === 'Anonymous', 'anonymous response has no name or email');
ok(get(3, 'Recommend to a Friend (0-10)') === '' && get(3, 'Programming') === '', 'skipped ratings stay blank');

ok(get(3, 'Facility Improvements') === '', 'a skipped facility answer stays blank');

const r4 = sandbox.memberSurvey_({ action: 'memberSurvey', rid: 'TEST-33333333-cccc', satisfaction: 7 });
ok(r4.saved === false && r4.status === 'error' && resp.getLastRow() === 3, 'missing or bad satisfaction is refused');
// The old page had a hidden bot-check field. A member's browser auto-filled it on 2026-12-09 and the
// response was set aside, so a filled field no longer matters.
const r5 = sandbox.memberSurvey_({ action: 'memberSurvey', rid: 'TEST-44444444-dddd', satisfaction: 4, hp: 'member@example.com' });
ok(r5.saved === true && !r5.filtered && r5.row === 4 && !book.getSheetByName('Filtered'), 'a filled hidden field (browser auto-fill on the old page) no longer sets the response aside');
const r6 = sandbox.memberSurvey_({ action: 'memberSurvey', rid: 'x', satisfaction: 1, name: 'Real Person' });
ok(r6.saved === true && /^srv-/.test(String(get(5, 'Response ID'))), 'a missing id gets a server-made one');
// Each top coach has its own "why" box since 2026-12-08 (topCoachNotes).
const coachRowsNotes = coach.getLastRow();
const r6c = sandbox.memberSurvey_({ action: 'memberSurvey', rid: 'TEST-6c6c6c6c-why1', satisfaction: 5,
  topCoaches: ['Riley McNamara', 'Greg Strootman', 'Kevin Schuetz'],
  topCoachNotes: [{ coach: 'Kevin Schuetz', note: '=cmd' }, { coach: 'Riley McNamara', note: 'Knows my name.' }, { coach: 'Riley McNamara', note: 'dupe' }, { coach: 'Not Picked', note: 'x' }, null] });
ok(r6c.saved === true && get(6, 'What They Like About Them') === 'Riley McNamara: Knows my name.\n\nKevin Schuetz: =cmd',
  'each top coach\'s "why" is listed under their name: ' + JSON.stringify(get(6, 'What They Like About Them')));
ok(coach.getLastRow() === coachRowsNotes + 3 && coach.cell(coachRowsNotes + 1, 4) === 'Knows my name.' && coach.cell(coachRowsNotes + 2, 4) === '' && coach.cell(coachRowsNotes + 3, 4) === "'=cmd",
  'each top coach row carries that coach\'s own comment, and a coach who was not picked gets no row');
// The page before that had one box for all the picks, and it could arrive with no coach picked.
const coachRowsBefore = coach.getLastRow();
const r6b = sandbox.memberSurvey_({ action: 'memberSurvey', rid: 'TEST-6b6b6b6b-why0', satisfaction: 4, topCoachesWhy: 'They all care.', tenure: '6-8 years' });
ok(r6b.saved === true && get(7, 'What They Like About Them') === 'They all care.' && get(7, 'Top Coaches') === '' && coach.getLastRow() === coachRowsBefore,
  'a "why" with no coach picked is kept on Responses and adds no coach row');
ok(get(7, 'Member For') === '6-8 years' && get(2, 'Member For') === '1-2 years', 'membership length stored as picked');

/* ---------- capacity ---------- */
const many = { action: 'memberSurvey', rid: 'TEST-55555555-eeee', satisfaction: 4, programs: [] };
const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], times = [];
for (let m = 300; m <= 1140; m += 30) { const h = Math.floor(m / 60), mm = m % 60; times.push((h % 12 === 0 ? 12 : h % 12) + ':' + (mm < 10 ? '0' : '') + mm + ' ' + (h < 12 ? 'AM' : 'PM')); }
ok(times.length === 29 && times[0] === '5:00 AM' && times[28] === '7:00 PM', '29 half-hour times from 5:00 AM to 7:00 PM');
const all = []; days.forEach(d => times.forEach(t => all.push(d + ' ' + t)));
['CrossFit', 'Hyrox', "Women's", 'Olympic Lifting (Kratos)', 'KodaShred (Functional Bodybuilding)', 'Gymnastics'].forEach(p => many.programs.push({ program: p, slots: all }));
const r7 = sandbox.memberSurvey_(many);
ok(r7.saved === true && cls.getLastRow() === 8 + 6 * 203 && cls.maxRows >= cls.getLastRow(), 'every one of the 203 slots is accepted and the grid grows past 1000 rows (' + cls.getLastRow() + ')');

/* ---------- owner-only actions need the key ---------- */
console.log('Admin key');
ok(/^[0-9a-f]{64}$/.test(run('MSURVEY_KEY_SHA256')), 'the code holds a SHA-256, not a key');
// The real key is not in this repo, so swap in the hash of a throwaway key for the checks below.
const TEST_KEY = 'unit-test-key-' + 'x'.repeat(24);
sandbox.__h = require('crypto').createHash('sha256').update(TEST_KEY).digest('hex');
run('MSURVEY_KEY_SHA256 = __h');
const admin = (op, key, extra) => sandbox.memberSurveyAdmin_(Object.assign({ action: 'memberSurveyAdmin', op, key }, extra));
const rowsBefore = resp.getLastRow();
['info', 'values', 'rebuild', 'clearTests', 'rescue'].forEach(op => {
  const noKey = admin(op, undefined, { sheet: 'Responses' }), badKey = admin(op, TEST_KEY + '!', { sheet: 'Responses' }), short = admin(op, 'abc', { sheet: 'Responses' });
  ok([noKey, badKey, short].every(r => r.status === 'error' && !r.id && !r.url && !r.values && !r.cleared && r.moved === undefined), op + ' is refused without the right key');
});
ok(resp.getLastRow() === rowsBefore, 'refused calls changed nothing');
ok(sandbox.memberSurveyAdmin_(null).status === 'error' && admin('nope', TEST_KEY).status === 'error', 'empty call and unknown op are refused');
const info = admin('info', TEST_KEY);
ok(info.status === 'ok' && info.id === 'BOOK1' && info.responses === rowsBefore - 1, 'info with the key returns the sheet and counts');
const vals = admin('values', TEST_KEY, { sheet: 'Responses' });
ok(vals.status === 'ok' && vals.sheetName === 'Responses' && vals.values.length === rowsBefore && vals.values[0][0] === 'Timestamp', 'values with the key returns the tab');
ok(admin('values', TEST_KEY, { sheet: 'No Such Tab' }).status === 'error', 'values for a missing tab is an error');
ok(admin('rebuild', TEST_KEY).status === 'ok', 'rebuild with the key works');
const pub = sandbox.memberSurvey_({ action: 'memberSurvey', rid: 'TEST-66666666-ffff', satisfaction: 5 });
ok(!('id' in pub) && !('url' in pub), 'a public submission never gets the sheet id or link back');
const legacy = sandbox.memberSurvey_({ action: 'memberSurvey', rid: 'TEST-77777777-gggg', satisfaction: 4, facility: ['Heating & cooling', 'Parking'], facilityNotes: 'Fans by the rig.' });
ok(legacy.saved === true && get(legacy.row, 'Facility Improvements') === 'Heating & cooling\nParking\nFans by the rig.', 'an old copy of the page (facility picks + notes) is still kept as text');

/* ---------- rescue: what the old bot-check set aside goes back into the results ---------- */
console.log('Rescue');
const filt = book.insertSheet('Filtered', book.sheets.length);
const sentAt = new Date(2026, 11, 9, 11, 13, 10);
filt.appendRow([sentAt, 'TEST-88888888-resc', JSON.stringify({ action: 'memberSurvey', v: 1, rid: 'TEST-88888888-resc', anonymous: false, name: 'Test Rescued', email: 'rescued@example.com',
  satisfaction: 5, recommend: 10, topCoaches: ['Riley McNamara', 'Nate Roy'], topCoachNotes: [{ coach: 'Nate Roy', note: 'Great energy.' }], tenure: '6-8 years', hp: 'rescued@example.com' })]);
filt.appendRow([new Date(2026, 11, 9, 12, 0, 0), 'junk', 'not a response']);
filt.appendRow([new Date(2026, 11, 9, 12, 5, 0), 'TEST-77777777-gggg', JSON.stringify({ action: 'memberSurvey', rid: 'TEST-77777777-gggg', satisfaction: 4, hp: 'x' })]);
const rowsPre = resp.getLastRow(), coachPre = coach.getLastRow();
const resc = admin('rescue', TEST_KEY);
ok(resc.status === 'ok' && resc.moved === 1 && resc.skipped === 1 && resc.already === 1 && !resc.url && !resc.id,
  'rescue moves the set-aside response, skips what is not a response, and does not double a response already stored: ' + JSON.stringify(resc));
const rr = resp.getLastRow();
ok(rr === rowsPre + 1 && get(rr, 'Response ID') === 'TEST-88888888-resc' && get(rr, 'Name') === 'Test Rescued' && get(rr, 'Sent As') === 'Signed' && get(rr, 'Overall Satisfaction (1-5)') === 5,
  'the rescued response is a normal row in Responses');
ok(get(rr, 'Timestamp').getTime() === sentAt.getTime() && coach.cell(coachPre + 1, 1).getTime() === sentAt.getTime(), 'it keeps the time it was first sent');
ok(coach.getLastRow() === coachPre + 2 && coach.cell(coachPre + 2, 2) === 'Nate Roy' && coach.cell(coachPre + 2, 4) === 'Great energy.', 'its coach rows are added');
ok(filt.getLastRow() === 3 && filt.cell(1, 4) === 'Moved to Responses, row ' + rr && !filt.cell(2, 4) && /^Already in Responses, row \d+$/.test(filt.cell(3, 4)), 'Filtered rows are kept and marked, nothing is deleted');
const resc2 = admin('rescue', TEST_KEY);
ok(resc2.moved === 0 && resc2.already === 2 && resc2.skipped === 1 && resp.getLastRow() === rr && coach.getLastRow() === coachPre + 2, 'running rescue again changes nothing');

/* ---------- clear tests ---------- */
const cleared = admin('clearTests', TEST_KEY);
ok(cleared.cleared.Responses.remaining === 1 && get(2, 'Name') === 'Real Person', 'clear-tests keeps the real row, removes TEST rows: ' + JSON.stringify(cleared.cleared));
ok(coach.getLastRow() === 1 && cls.getLastRow() === 1, 'clear-tests empties the test rows from the long tabs');

/* ---------- summary formulas ---------- */
console.log('Summary');
const sum = book.getSheetByName('Summary');
const formulas = sum.rows.map(r => r[1]).filter(v => typeof v === 'string' && v.startsWith('='));
ok(formulas.length > 50, formulas.length + ' formulas on the Summary tab');
ok(sum.rows.every(r => r.length === 3), 'every Summary row is 3 cells wide');
const idCol = run('mSurveyLetter_(mSurveyCol_("Response ID"))');
ok(sum.cell(2, 2) === '=COUNTA(Responses!' + idCol + '2:' + idCol + ')', 'total counts the Response ID column (' + idCol + ')');
ok(run('mSurveyLetter_(1)') === 'A' && run('mSurveyLetter_(26)') === 'Z' && run('mSurveyLetter_(27)') === 'AA' && run('mSurveyLetter_(33)') === 'AG', 'column letters');
let balanced = true;
sum.rows.concat(book.getSheetByName('Class Demand').rows).forEach(r => r.forEach(v => {
  if (typeof v !== 'string' || !v.startsWith('=')) return;
  let depth = 0, inStr = false;
  for (const ch of v) { if (ch === '"') inStr = !inStr; else if (!inStr && ch === '(') depth++; else if (!inStr && ch === ')') depth--; }
  if (depth !== 0 || inStr) { balanced = false; console.log('    unbalanced: ' + v); }
}));
ok(balanced, 'all formulas have balanced quotes and brackets');
ok(!sum.rows.some(r => /facility/i.test(String(r[0]))), 'no facility tally on the Summary (it is a written answer now)');
if (PRINT) { sum.rows.forEach((r, i) => console.log(String(i + 1).padStart(3) + ' | ' + r.join(' | '))); book.getSheetByName('Class Demand').rows.forEach(r => console.log(r.join(' | '))); }

/* ---------- column changes never move an answer ---------- */
console.log('Columns');
const headerNow = () => { const r = resp.rows[0].slice(); while (r.length && (r[r.length - 1] === '' || r[r.length - 1] === undefined)) r.pop(); return r; };
const realId = get(2, 'Response ID');
// 1. Answers exist and the code gains a heading at the end: it is added, nothing moves.
run('MSURVEY_HEADERS.push("New Question"); MSURVEY_WIDTHS.push(200)');
run('mSurveyBook_()');
ok(headerNow().length === 33 && headerNow()[32] === 'New Question' && get(2, 'Name') === 'Real Person' && get(2, 'Response ID') === realId,
  'a heading added at the end appears, and the existing answer stays under its own headings');
// 2. Answers exist and a heading disappears from the code: stop, change nothing.
run('MSURVEY_HEADERS.pop(); MSURVEY_WIDTHS.pop()');
let threw = '';
try { sandbox.memberSurvey_({ action: 'memberSurvey', rid: 'TEST-88888888-hhhh', satisfaction: 5 }); } catch (e) { threw = String(e.message); }
ok(/no longer match/.test(threw) && resp.getLastRow() === 2 && headerNow().length === 33, 'a removed heading with answers present stops with an error and changes nothing');
// 3. The real case from 2026-12-02: the old 33-column layout (with Facility Details) and no answers yet.
resp.deleteRows(2, 1);
const oldLayout = H.slice(); oldLayout.splice(H.indexOf('Facility Improvements') + 1, 0, 'Facility Details');
resp.rows[0] = oldLayout; resp.maxCols = 33;
run('mSurveyBook_()');
ok(headerNow().length === 32 && headerNow().every((v, i) => v === H[i]) && resp.maxCols === 32, 'an empty tab on the old layout is re-headed to the 32 current columns');
ok(sum.cell(2, 2) === '=COUNTA(Responses!AF2:AF)', 'and the Summary is rebuilt against the new columns: ' + sum.cell(2, 2));
const after = sandbox.memberSurvey_({ action: 'memberSurvey', rid: 'TEST-99999999-iiii', satisfaction: 5, facility: 'Fans', name: 'Layout Check' });
ok(after.saved === true && get(2, 'Facility Improvements') === 'Fans' && get(2, 'Response ID') === 'TEST-99999999-iiii' && resp.rows[1].length === 32, 'the next answer lands under the right headings');

/* ---------- site lists match the lists the Summary counts ---------- */
console.log('Site vs backend lists');
function siteList(name) {
  const m = new RegExp('var ' + name + ' = (\\[[\\s\\S]*?\\]);').exec(site);
  if (!m) throw new Error('index.html: no list ' + name);
  return vm.runInNewContext('(' + m[1] + ')');
}
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
ok(same(siteList('ASPECTS').filter(v => v !== 'Other'), run('MSURVEY_ASPECTS')), 'coaching aspects');
ok(!/var FACILITY\b/.test(site) && run('typeof MSURVEY_FACILITY') === 'undefined', 'no facility option list on either side (short answer)');
ok(same(siteList('PROGRAMS').map(p => p.v).filter(v => v !== 'Other'), run('MSURVEY_PROGRAMS')), 'programs');
ok(same(siteList('TENURE'), run('MSURVEY_TENURE')), 'membership length options');
ok(same(siteList('ATTENDS'), run('MSURVEY_ATTENDS')), 'classes taken options');
ok(same(siteList('AREAS').map(a => a.k), run('MSURVEY_AREAS').map(a => a[0])), 'area rating keys');
const coaches = siteList('COACHES');
ok(coaches.length === 25 && new Set(coaches).size === 25 && coaches.includes('Justin Bergh') && same(coaches, coaches.slice().sort()), coaches.length + ' coaches, no repeats, A to Z');
// A coach can be shown under another name (Casey Oursland) while answers stay under the stored one.
const shownAs = (() => { const m = /var SHOWN_AS = (\{[^}]*\});/.exec(site); if (!m) throw new Error('index.html: no SHOWN_AS'); return vm.runInNewContext('(' + m[1] + ')'); })();
const shownList = coaches.map(c => shownAs[c] || c);
ok(Object.keys(shownAs).every(k => coaches.includes(k)) && coaches.includes('Casey Skram') && shownAs['Casey Skram'] === 'Casey Oursland', 'Casey is stored as Casey Skram and shown as Casey Oursland');
ok(new Set(shownList).size === 25 && same(shownList, shownList.slice().sort()), 'the names as shown have no repeats and are still A to Z');

console.log(failed ? '\n' + failed + ' check(s) FAILED' : '\nAll checks passed');
process.exit(failed ? 1 : 0);
