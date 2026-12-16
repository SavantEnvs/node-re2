// Constructor + pattern translation (lib/new.cc, pattern.cc, accessors.cc, to_string.cc).
// Input: flag byte, pattern bytes.
return (function (data) {
  if (data.length < 1) return;
  const flags = flagsOf(data[0]);
  const pat = data.subarray(1);
  const res = [mk(pat.toString('utf8'), flags), mk(Buffer.from(pat), flags)];
  for (const re of res) {
    if (!re) continue;
    guard(() => [re.source, re.internalSource, re.flags, re.toString(), re.global, re.ignoreCase,
      re.multiline, re.dotAll, re.unicode, re.sticky, re.hasIndices, re.lastIndex]);
    guard(() => new RE2(re));
    guard(() => new RE2(re, 'g'));
  }
  let rx = null;
  try { rx = new RegExp(pat.toString('utf8'), flags.replace('u', '')); } catch (e) {}
  if (rx) guard(() => new RE2(rx).toString());
})
