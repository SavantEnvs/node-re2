// replace with string templates ($1 $& $` $' $<name>) and function replacers (lib/replace.cc).
// Input: flag byte, pattern\ntemplate\nsubject.
return (function (data) {
  if (data.length < 1) return;
  const flags = flagsOf(data[0]);
  const [pat, tmpl, subj] = splitN(data.subarray(1), 3);
  const re = mk(patOf(pat, data[0]), flags);
  if (!re) return;
  const s = subj.toString('utf8'), t = tmpl.toString('utf8');
  guard(() => re.replace(s, t));
  guard(() => re.replace(Buffer.from(subj), Buffer.from(tmpl)));
  guard(() => re.replace(Buffer.from(subj), t));
  guard(() => re.replace(s, (...a) => String(a[0]) + t));
  const fn = (...a) => a[a.length > 2 ? 1 : 0];
  fn.useBuffers = true;
  guard(() => re.replace(Buffer.from(subj), fn));
  guard(() => s.replace(re, t));
})
