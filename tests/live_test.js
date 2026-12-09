// Live check of the member-survey backend. Every row it writes is a TEST row.
// Usage: node tests/live_test.js <exec url> <key file> submit|read|rows|rebuild|rescue|clear|locked
//   rescue  moves anything the old bot-check set aside (the Filtered tab) into the results
//   submit  posts four TEST responses (one twice) and prints what the sheet now shows
//   read    prints the Summary and Class Demand tabs
//   rebuild rebuilds the Summary tab from the backend's current option lists, then prints it
//   rows    read, plus the first rows of Responses, Coach Feedback and Class Requests
//   clear   removes every TEST row
//   locked  checks that nothing answers without the key (needs no key file: pass - for it)
// The key file is Kevin's member-survey-admin-key.txt (a KEY= line). The key is sent in the POST
// body only and is never printed. No real names or emails are used.
const fs = require('fs');
const api = process.argv[2];
const keyFile = process.argv[3];
const mode = process.argv[4] || 'read';
if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(api || '')) { console.error('Pass the /exec URL.'); process.exit(2); }
let KEY = '';
if (mode !== 'locked') {
  const m = keyFile && fs.existsSync(keyFile) && fs.readFileSync(keyFile, 'utf8').match(/^KEY=(\S+)/m);
  if (!m) { console.error('Pass the key file (it needs a KEY= line).'); process.exit(2); }
  KEY = m[1];
}

// Each call gives up after 90 seconds, so a stuck request fails loudly instead of hanging.
const get = async qs => (await fetch(api + '?' + qs, { redirect: 'follow', signal: AbortSignal.timeout(90000) })).text();
const post = async body => {
  const res = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow', signal: AbortSignal.timeout(90000) });
  const text = await res.text();
  try { return JSON.parse(text); } catch (e) { throw new Error('reply was not JSON (HTTP ' + res.status + '): ' + text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200)); }
};
const admin = (op, extra) => post(Object.assign({ action: 'memberSurveyAdmin', key: KEY, op }, extra));
const tab = async name => {
  const j = await admin('values', { sheet: name });
  if (j.status !== 'ok' || j.sheetName !== name) throw new Error('asked for ' + name + ', got ' + JSON.stringify(j).slice(0, 120));
  return j.values;
};
const show = (name, values, max) => {
  console.log('\n--- ' + name + ' (' + values.length + ' rows) ---');
  values.slice(0, max || 400).forEach((r, i) => { if (r.some(c => c !== '')) console.log(String(i + 1).padStart(3) + ' | ' + r.map(c => String(c).replace(/\n/g, ' / ').slice(0, 70)).join(' | ')); });
};
const stamp = Date.now().toString(36);
const A = {
  action: 'memberSurvey', v: 1, rid: 'TEST-' + stamp + '-aaaaaaaa', anonymous: false, name: 'Test Member One', email: 'one@example.com',
  satisfaction: 5, recommend: 10, areas: { programming: 5, coaching: 5, community: 5, classTimes: 3, equipment: 2, cleanliness: 4, communication: 3, value: 4 },
  favorite: 'The 6 AM crew.', doesWell: '=1+1 should stay text', changeOne: 'More rowers.',
  equipment: 'More rowers', facility: 'Fans by the rig, and more parking.',
  aspects: ['Motivation and energy', 'Clear instruction and demonstrations', 'Other: remembering names'],
  topCoaches: ['Riley McNamara', 'Greg Strootman', 'Kevin Schuetz'],
  topCoachNotes: [{ coach: 'Riley McNamara', note: 'Knows my name.' }, { coach: 'Kevin Schuetz', note: 'Great cues.' }],
  improve: [{ coach: 'Casey Skram', note: 'Start on time.' }, { coach: 'Dani Sakala', note: '' }],
  programs: [{ program: 'CrossFit', slots: ['Mon 4:30 PM', 'Tue 4:30 PM', 'Sat 5:00 AM', 'Fri 7:00 PM', 'Fri 12:00 PM'] }, { program: 'Gymnastics', slots: [] }, { program: 'Other: Yoga', slots: ['Wed 12:30 PM'] }],
  scheduleNotes: 'Longer open gym.', tenure: '1-2 years', attends: ['CrossFit', 'Open Gym'], anythingElse: 'Thanks!', src: 'livetest', hp: ''
};
const B = { action: 'memberSurvey', v: 1, rid: 'TEST-' + stamp + '-bbbbbbbb', anonymous: true, name: 'Should Not Appear', email: 'hidden@example.com', satisfaction: 3 };
const C = {
  action: 'memberSurvey', v: 1, rid: 'TEST-' + stamp + '-cccccccc', anonymous: true, name: '', email: '', satisfaction: 4, recommend: 6,
  areas: { programming: 4, equipment: 3 }, facility: 'Better lighting.', aspects: ['Motivation and energy', 'Personalized cues/corrections'],
  topCoaches: ['Riley McNamara', 'Kevin Schuetz', 'Maggie Kerrigan', 'Nate Roy'],
  improve: [{ coach: 'Casey Skram', note: 'More cues during lifts.' }],
  programs: [{ program: 'CrossFit', slots: ['Mon 4:30 PM', 'Wed 4:30 PM'] }, { program: "Women's", slots: ['Sat 8:00 AM'] }, { program: 'KodaShred (Functional Bodybuilding)', slots: ['Mon 4:30 PM'] }],
  tenure: '6-8 years', attends: ['CrossFit', "Women's Strength", 'Kratos (Olympic lifting)']
};
const D = { action: 'memberSurvey', v: 1, rid: 'TEST-' + stamp + '-dddddddd', anonymous: false, name: 'Test Member Two', satisfaction: 2, recommend: 8, topCoachesWhy: 'A why with no coach picked.', tenure: 'Less than 6 months' };

// What the sheet link and counts look like, with the sheet id and link left out of the printout.
const brief = info => JSON.stringify({ status: info.status, error: info.error || info.message, responses: info.responses, coachRows: info.coachRows, classRows: info.classRows, tabs: (info.tabs || []).map(t => t.name) });

(async () => {
  if (mode === 'locked') {
    let bad = 0;
    const leak = s => /docs\.google\.com|"id"|"values"|"cleared"|summaryRows/.test(s);
    for (const qs of ['action=memberSurveyInfo', 'action=memberSurveyRebuildSummary', 'action=memberSurveyClearTests']) {
      const t = await get(qs); const l = leak(t); if (l) bad++;
      console.log((l ? 'LEAK  ' : 'ok    ') + 'GET ?' + qs + ' -> ' + t.replace(/\s+/g, ' ').slice(0, 60));
    }
    for (const op of ['info', 'values', 'rebuild', 'clearTests', 'rescue']) {
      for (const [label, key] of [['no key', undefined], ['wrong key', 'wrong-key-wrong-key-wrong-key-wrong-key']]) {
        const j = await post({ action: 'memberSurveyAdmin', op, key, sheet: 'Responses' }); const l = j.status !== 'error' || leak(JSON.stringify(j)); if (l) bad++;
        console.log((l ? 'LEAK  ' : 'ok    ') + 'POST admin ' + op + ' (' + label + ') -> ' + JSON.stringify(j).slice(0, 60));
      }
    }
    console.log(bad ? '\n' + bad + ' LEAK(S)' : '\nNothing answers without the key');
    process.exit(bad ? 1 : 0);
  }
  const info = await admin('info');
  console.log('info:', brief(info));
  if (info.status !== 'ok') process.exit(1);
  if (mode === 'clear') { console.log('clear:', JSON.stringify(await admin('clearTests'))); console.log('info:', brief(await admin('info'))); return; }
  if (mode === 'rescue') { console.log('rescue:', JSON.stringify(await admin('rescue'))); console.log('info:', brief(await admin('info'))); return; }
  if (mode === 'rebuild') { const r = await admin('rebuild'); console.log('rebuild:', JSON.stringify({ status: r.status, error: r.error || r.message, summaryRows: r.summaryRows })); if (r.status !== 'ok') process.exit(1); }
  if (mode === 'submit') {
    for (const [label, body] of [['A signed, full', A], ['A again (same id)', A], ['B anonymous, minimal', B], ['C anonymous, partial', C], ['D signed, minimal', D],
      ['bad (no rating)', { action: 'memberSurvey', rid: 'TEST-' + stamp + '-eeeeeeee' }]]) {
      console.log(label + ':', JSON.stringify(await post(body)));
    }
  }
  const sum = await tab('Summary');
  show('Summary', sum);
  const errs = sum.flat().filter(c => /^#(REF|N\/A|ERROR|VALUE|NAME|DIV)/.test(String(c)));
  console.log(errs.length ? '\nSUMMARY HAS ERRORS: ' + errs.join(', ') : '\nNo error cells on Summary');
  show('Class Demand', await tab('Class Demand'), 40);
  if (mode === 'submit' || mode === 'rows') {
    show('Responses', await tab('Responses'), 12);
    show('Coach Feedback', await tab('Coach Feedback'), 20);
    show('Class Requests', await tab('Class Requests'), 20);
  }
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
