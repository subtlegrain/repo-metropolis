/** Fetch a real ~5k-file repo tree and time parse → layout → instance buffers. Fails if > 1 s. */
import { parseRepoInput } from '../src/lib/github';
import { parseTree } from '../src/lib/tree';
import { layoutCity } from '../src/lib/treemap';
import { buildInstanceBuffers } from '../src/lib/buffers';
import { getRepoTree } from './tree-source';

const ref = parseRepoInput(process.argv[2] ?? 'facebook/react')!;
const src = await getRepoTree(ref);
console.log(`fetched ${ref.owner}/${ref.repo}@${src.branch} via ${src.via} in ${src.fetchMs.toFixed(0)} ms`);

const runs: number[] = [];
let summary = '';
for (let i = 0; i < 5; i++) {
  const t0 = performance.now();
  const parsed = parseTree(src.raw);
  const t1 = performance.now();
  const layout = layoutCity(parsed.root);
  const t2 = performance.now();
  const bufs = buildInstanceBuffers(layout);
  const t3 = performance.now();
  runs.push(t3 - t0);
  summary = `${parsed.files.length} files, ${parsed.dirCount} dirs → ${bufs.buildings.count} towers, ${bufs.districts.count} districts | parse ${(t1 - t0).toFixed(1)} ms, layout ${(t2 - t1).toFixed(1)} ms, buffers ${(t3 - t2).toFixed(1)} ms`;
}
const first = runs[0];
const best = Math.min(...runs);
console.log(summary);
console.log(`total: first run ${first.toFixed(1)} ms (cold), best ${best.toFixed(1)} ms (warm)`);
if (first > 1000) {
  console.error('FAIL: layout pipeline exceeded 1 s');
  process.exit(1);
}
console.log('PASS: < 1 s');
