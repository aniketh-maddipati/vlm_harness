// node lumina-files.test.mjs
// What a source's files are called and how they fold: camera cards by their layout, a person's own folders by their names.
import { createRequire } from 'node:module';
const F = createRequire(import.meta.url)('./lumina-files.js');
let bad = 0; const ok = (m, a, b) => { const x = JSON.stringify(a), y = JSON.stringify(b); console.log((x === y ? 'ok   ' : 'FAIL ') + m); if (x !== y) { bad++; console.log('  got  ' + x + '\n  want ' + y); } };
const seen = (p, c = []) => { const out = [], w = (k, d) => k.kids.forEach(x => { out.push([d, F.label(x), x.tag || '', x.n, x.v]); w(x, d + 1); }); w(F.tree(p, c), 0); return out; };

ok('a Sony card: photos and clips by name, wrappers gone, proxies last', seen(['DCIM/100MSDCF/DSC00002.ARW', 'DCIM/100MSDCF/DSC00001.ARW', 'DCIM/101MSDCF/DSC09999.ARW'], ['PRIVATE/M4ROOT/CLIP/C0001.MP4', 'PRIVATE/M4ROOT/SUB/C0001S03.MP4', 'PRIVATE/AVCHD/BDMV/STREAM/00001.MTS']),
  [[0, 'Sony photos', '100', 2, 0], [0, 'Sony photos', '101', 1, 0], [0, 'Sony clips', '', 0, 1], [0, 'Sony proxies', '', 0, 1]]);
ok('a clip outside any named folder stands loose', F.tree([], ['PRIVATE/AVCHD/BDMV/STREAM/00001.MTS']).files.length, 1);
ok('the copy of a card keeps the name it was given', seen(['2026-12-22_card/DCIM/100MSDCF/DSC1.ARW'], ['2026-12-22_card/PRIVATE/M4ROOT/CLIP/C0001.MP4']), [[0, '2026-12-22_card', '', 1, 1], [1, 'Sony photos', '100', 1, 0], [1, 'Sony clips', '', 0, 1]]);
ok('other makers', ['100CANON', '101EOSR5', '100NIKON', '102ND850', '100NCZ_8', '100_FUJI', '100_PANA', '100OLYMP', '100GOPRO', '100APPLE', '100MEDIA', 'DJI_001', '202612__', '100ABCDE'].map(d => F.describe('DCIM/' + d + '/a.jpg').map(x => [x.maker, x.tag].join(' '))[0]),
  ['Canon 100', 'Canon 101', 'Nikon 100', 'Nikon 102', 'Nikon 100', 'Fujifilm 100', 'Panasonic 100', 'Olympus 100', 'GoPro 100', 'iPhone 100', 'DJI 100', 'DJI 001', 'iPhone Dec 2026', 'Camera 100']);
ok('a person’s own folders are theirs', seen(['Trips/Kyoto/a.ARW', 'Trips/Kyoto/b.ARW', '200Weddings/c.ARW', 'SUB/d.ARW', '100hello/e.ARW']), [[0, '100hello', '', 1, 0], [0, '200Weddings', '', 1, 0], [0, 'SUB', '', 1, 0], [0, 'Trips / Kyoto', '', 2, 0]]);
ok('in the camera’s order', F.tree(['DSC10.ARW', 'DSC9.ARW', 'DSC100.ARW'], []).files.map(f => f.rel), ['DSC9.ARW', 'DSC10.ARW', 'DSC100.ARW']);
const T = F.tree(['a/1.ARW'], ['PRIVATE/M4ROOT/CLIP/C1.MP4', 'PRIVATE/M4ROOT/SUB/C1S03.MP4', 'air:x.MOV']);
ok('all of it leaves proxies out', F.real(T).map(f => f.rel).sort(), ['PRIVATE/M4ROOT/CLIP/C1.MP4', 'a/1.ARW', 'air:x.MOV']);
ok('AirDrops have a row of their own', T.kids.map(F.label), ['a', 'Sony clips', 'From iPhone', 'Sony proxies']);
const G = F.rows(F.tree(Array.from({ length: 10 }, (_, i) => `d/${i}.ARW`), []), () => true, 800, 120), c = G.flat;
ok('even rows, inside the width', [c.length, c.every(x => x.x + x.w <= 800.5), new Set(c.map(x => Math.round(x.w))).size], [10, true, 1]);
{ const t = process.hrtime.bigint(), P = Array.from({ length: 20000 }, (_, i) => `DCIM/${100 + (i / 1000 | 0)}MSDCF/DSC${i}.ARW`), r = F.rows(F.tree(P, []), () => true, 1300, 120), ms = Number(process.hrtime.bigint() - t) / 1e6; console.log('     20,000 files laid out in ' + ms.toFixed(0) + ' ms'); ok('20,000 files in under a second', [r.flat.length, ms < 1000], [20000, true]); }
console.log(bad ? `\n${bad} FAILED` : '\nall ok'); process.exit(bad ? 1 : 0);
