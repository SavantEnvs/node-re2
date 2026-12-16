// Known-answer checks of node-re2's public API, run by mayhem/test.sh through the re2-node host
// (mayhem/build/re2-node: lib/*.cc built with upstream's normal flags). Expectations are taken from
// upstream's tests/*.mjs and RegExp semantics. Prints "ORACLE passed=N failed=M".
'use strict';
const RE2 = require('re2');
let passed = 0, failed = 0;
function eq(name, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) passed++;
  else { failed++; console.log(`FAIL ${name}: got ${a} want ${e}`); }
}
function check(name, f, expected) {
  let v;
  try { v = f(); } catch (e) { v = 'THREW ' + e.name; }
  eq(name, v, expected);
}
const arr = r => r && Array.from(r);
const bufs = a => a && a.map(x => Buffer.isBuffer(x) ? x.toString() : x);

check('exec basic', () => arr(new RE2('a(b*)', 'i').exec('aBbC')), ['aBb', 'Bb']);
check('exec index', () => new RE2('quick\\s(brown).+?(jumps)', 'ig').exec('The Quick Brown Fox Jumps Over').index, 4);
check('exec global loop', () => { const re = new RE2('ab*', 'g'), out = []; let m; while ((m = re.exec('abbcdefabh'))) out.push(m[0], re.lastIndex); return out; }, ['abb', 3, 'ab', 9]);
check('exec sticky', () => { const re = new RE2('foo', 'y'); re.lastIndex = 3; return [arr(re.exec('barfoo')), re.lastIndex]; }, [['foo'], 6]);
check('exec unicode index', () => new RE2('b').exec('\u{1F600}ab').index, 3);
check('exec empty subject (#212)', () => arr(new RE2('^.*?').exec('')), ['']);
check('exec empty buffer (#212)', () => bufs(arr(new RE2('^.*?').exec(Buffer.alloc(0)))), ['']);
check('exec buffer', () => bufs(arr(new RE2('(\\d+)-(\\d+)').exec(Buffer.from('x 12-345 y')))), ['12-345', '12', '345']);
check('exec buffer index utf8', () => new RE2('b').exec(Buffer.from('éab')).index, 3);
check('named groups', () => ({...new RE2('(?<y>\\d{4})-(?<m>\\d{2})').exec('on 2024-06 ok').groups}), {y: '2024', m: '06'});
check('indices', () => new RE2('a(b)', 'd').exec('xab').indices.map(x => Array.from(x)), [[1, 3], [2, 3]]);
check('test true', () => new RE2('^\\w+$').test('hello_42'), true);
check('test false', () => new RE2('^\\d+$').test('12a'), false);
check('test empty buffer', () => new RE2('^$').test(Buffer.alloc(0)), true);
check('match global', () => arr('one 1 two 22 three 333'.match(new RE2('\\d+', 'g'))), ['1', '22', '333']);
check('match none', () => 'abc'.match(new RE2('z', 'g')), null);
check('search', () => 'hello world'.search(new RE2('wor')), 6);
check('search miss', () => new RE2('xyz').search('hello'), -1);
check('search utf16', () => '\u{1F600}x'.search(new RE2('x')), 2);
check('replace template', () => 'John Smith'.replace(new RE2('(\\w+)\\s(\\w+)'), '$2, $1'), 'Smith, John');
check('replace global', () => 'aaa'.replace(new RE2('a', 'g'), 'b$&'), 'bababa');
check('replace pre/post', () => 'abc'.replace(new RE2('b'), "[$`|$']"), 'a[a|c]c');
check('replace named', () => '2024-06'.replace(new RE2('(?<y>\\d+)-(?<m>\\d+)'), '$<m>/$<y>'), '06/2024');
check('replace $$', () => 'x'.replace(new RE2('x'), '$$'), '$');
check('replace fn', () => 'a1b22'.replace(new RE2('\\d+', 'g'), (m, off) => `<${m}@${off}>`), 'a<1@1>b<22@3>');
check('replace buffer', () => new RE2('o', 'g').replace(Buffer.from('foo'), Buffer.from('0')).toString(), 'f00');
check('replace empty match', () => 'abc'.replace(new RE2('', 'g'), '-'), '-a-b-c-');
check('split', () => 'a, b,c'.split(new RE2(',\\s*')), ['a', 'b', 'c']);
check('split captures', () => 'a1b2c'.split(new RE2('(\\d)')), ['a', '1', 'b', '2', 'c']);
check('split limit', () => 'a,b,c,d'.split(new RE2(','), 2), ['a', 'b']);
check('split empty', () => 'abc'.split(new RE2('')), ['a', 'b', 'c']);
check('split buffer', () => bufs(new RE2(',').split(Buffer.from('x,y'))), ['x', 'y']);
check('matchAll', () => [...'a1b2'.matchAll(new RE2('[a-z](\\d)', 'g'))].map(m => m[1]), ['1', '2']);
check('source', () => new RE2('a/b').source, 'a\\/b');
check('flags', () => new RE2('a', 'migsyd').flags, 'dgimsuy');
check('toString', () => new RE2('a+', 'i').toString(), '/a+/iu');
check('internalSource', () => new RE2('\\d\\u0041').internalSource, '\\d\\x{0041}');
check('from RegExp', () => new RE2(/ab+c/gi).flags, 'giu');
check('lastIndex accessor', () => { const r = new RE2('a', 'g'); r.lastIndex = 5; return r.lastIndex; }, 5);
check('invalid pattern', () => new RE2('a('), 'THREW SyntaxError');
check('backref rejected', () => new RE2('(a)\\1'), 'THREW SyntaxError');
check('unicode class', () => new RE2('^\\p{Lu}+$').test('ÀB'), true);
check('unicode script', () => new RE2('^\\p{Script=Greek}+$').test('αβγ'), true);
check('getUtf8Length', () => RE2.getUtf8Length('é\u{1F600}'), 6);
check('getUtf16Length', () => RE2.getUtf16Length(Buffer.from('é\u{1F600}')), 3);
check('set test', () => new RE2.Set(['abc', '\\d+']).test('x42'), true);
check('set match', () => new RE2.Set(['abc', '\\d+', 'z']).match('abc 7'), [0, 1]);
check('set anchor', () => new RE2.Set(['b'], {anchor: 'start'}).match('ab'), []);
check('set size/sources', () => { const s = new RE2.Set(['a', 'b'], 'i'); return [s.size, s.sources, s.flags]; }, [2, ['a', 'b'], 'iu']);
check('set buffer', () => new RE2.Set(['é']).test(Buffer.from('café')), true);
check('set invalid', () => new RE2.Set(['(']), 'THREW SyntaxError');

console.log(`ORACLE passed=${passed} failed=${failed}`);
