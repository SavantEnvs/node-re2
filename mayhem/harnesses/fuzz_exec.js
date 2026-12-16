// exec / test / match / search / matchAll on string and Buffer subjects (lib/exec.cc, test.cc,
// match.cc, search.cc, addon.cc StrVal). Input: flag byte, lastIndex byte, pattern\nsubject.
return (function (data) {
  if (data.length < 2) return;
  const flags = flagsOf(data[0]);
  const lastIndex = data[1];
  const [pat, subj] = splitN(data.subarray(2), 2);
  const re = mk(patOf(pat, data[0]), flags);
  if (!re) return;
  const subjects = [subj.toString('utf8'), Buffer.from(subj), Buffer.alloc(0), ''];
  for (const s of subjects) {
    re.lastIndex = lastIndex;
    guard(() => {
      for (let i = 0; i < 64; i++) {
        const r = re.exec(s);
        if (!r || !re.global && !re.sticky) break;
        if (r.index !== undefined && r[0] !== undefined && r[0].length === 0) re.lastIndex++;
      }
    });
    re.lastIndex = lastIndex;
    guard(() => re.test(s));
    re.lastIndex = lastIndex;
    guard(() => re.match(s));
    guard(() => re.search(s));
    if (re.global && typeof s === 'string') guard(() => { let n = 0; for (const m of s.matchAll(re)) if (++n > 64) break; });
  }
  guard(() => RE2.getUtf8Length(subj.toString('utf8')));
  guard(() => RE2.getUtf16Length(subj));
})
