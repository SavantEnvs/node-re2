// split with limits and capture groups (lib/split.cc). Input: flag byte, limit byte, pattern\nsubject.
return (function (data) {
  if (data.length < 2) return;
  const flags = flagsOf(data[0]);
  const limit = data[1] === 255 ? undefined : data[1];
  const [pat, subj] = splitN(data.subarray(2), 2);
  const re = mk(patOf(pat, data[0]), flags);
  if (!re) return;
  const s = subj.toString('utf8');
  guard(() => re.split(s));
  guard(() => re.split(s, limit));
  guard(() => re.split(Buffer.from(subj), limit));
  guard(() => s.split(re, limit));
})
