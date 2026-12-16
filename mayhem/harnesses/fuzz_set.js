// RE2.Set (lib/set.cc). Input: flag byte, anchor byte, \n-separated patterns; last line = subject.
return (function (data) {
  if (data.length < 2) return;
  const flags = flagsOf(data[0]);
  const anchor = ['unanchored', 'start', 'both'][data[1] % 3];
  const lines = splitN(data.subarray(2), 9);
  let n = lines.length - 1;
  while (n > 0 && lines[n].length === 0 && lines[n - 1].length === 0) n--;
  const subj = lines[n];
  const pats = lines.slice(0, n).map((b, i) => i % 3 === 1 ? Buffer.from(b) : (i % 3 === 2 ? (mk(b.toString('utf8'), '') || b.toString('utf8')) : b.toString('utf8')));
  let set = null;
  try { set = new RE2.Set(pats, flags, {anchor}); } catch (e) { return; }
  guard(() => set.test(subj.toString('utf8')));
  guard(() => set.test(Buffer.from(subj)));
  guard(() => set.match(subj.toString('utf8')));
  guard(() => set.match(Buffer.from(subj)));
  guard(() => [set.sources, set.source, set.size, set.flags, set.anchor, set.toString()]);
})
