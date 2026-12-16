// Shared input decoding for the fuzz_*.js harnesses (prepended by build.sh).
// byte 0: flag bits g i m s u y d (bits 0-6); bit 7 = pass the pattern as a Buffer instead of a
// string (the Buffer branch of lib/new.cc), see patOf.
const FLAGS = 'gimsuyd';
function flagsOf(b) {
  let f = '';
  for (let i = 0; i < 7; i++) if (b & (1 << i)) f += FLAGS[i];
  return f;
}
function patOf(buf, b) {
  return b & 0x80 ? Buffer.from(buf) : buf.toString('utf8');
}
function splitN(buf, n) {
  const parts = [];
  let start = 0;
  for (let i = 0; i < n - 1; i++) {
    const j = buf.indexOf(10, start);
    if (j < 0) break;
    parts.push(buf.subarray(start, j));
    start = j + 1;
  }
  parts.push(buf.subarray(start));
  while (parts.length < n) parts.push(Buffer.alloc(0));
  return parts;
}
function mk(pattern, flags) {
  try {
    return new RE2(pattern, flags);
  } catch (e) {
    return null;
  }
}
function guard(f) {
  try {
    return f();
  } catch (e) {
    return undefined;
  }
}
