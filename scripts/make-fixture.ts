/** Build-time: snapshot a real repo tree into src/fixtures/sample.json (the city shown on first load). */
import { writeFileSync } from 'node:fs';
import { parseRepoInput } from '../src/lib/github';
import { getRepoTree } from './tree-source';

const ref = parseRepoInput(process.argv[2] ?? 'vitejs/vite');
if (!ref) throw new Error('usage: make-fixture owner/repo');
const t = await getRepoTree(ref);
const tree = t.raw.tree
  .filter((e) => e.type === 'blob')
  .map((e) => ({ path: e.path, type: 'blob', size: e.size ?? 0 }));
const fixture = {
  owner: t.owner, repo: t.repo, branch: t.branch, via: t.via,
  fetchedAt: new Date().toISOString().slice(0, 10),
  truncated: t.raw.truncated === true,
  tree,
};
const out = new URL('../src/fixtures/sample.json', import.meta.url);
writeFileSync(out, JSON.stringify(fixture));
console.log(`wrote ${tree.length} files of ${t.owner}/${t.repo}@${t.branch} (via ${t.via}) → src/fixtures/sample.json`);
