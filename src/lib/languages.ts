/** Extension / filename → language + colour. DOM-free. Colours loosely follow GitHub linguist. */

export interface Language {
  name: string;
  color: string; // #rrggbb
}

const L = (name: string, color: string): Language => ({ name, color });

export const LANGUAGES = {
  TypeScript: L('TypeScript', '#3178c6'),
  JavaScript: L('JavaScript', '#f1e05a'),
  JSON: L('JSON', '#8fa3b8'),
  Markdown: L('Markdown', '#e6edf3'),
  CSS: L('CSS', '#a86bff'),
  SCSS: L('SCSS', '#c6538c'),
  HTML: L('HTML', '#e34c26'),
  Vue: L('Vue', '#41b883'),
  Svelte: L('Svelte', '#ff3e00'),
  Python: L('Python', '#3572a5'),
  Rust: L('Rust', '#dea584'),
  Go: L('Go', '#00add8'),
  Java: L('Java', '#b07219'),
  Kotlin: L('Kotlin', '#a97bff'),
  Swift: L('Swift', '#f05138'),
  C: L('C', '#8a8f98'),
  'C++': L('C++', '#f34b7d'),
  'C#': L('C#', '#178600'),
  Ruby: L('Ruby', '#cc342d'),
  PHP: L('PHP', '#4f5d95'),
  Shell: L('Shell', '#89e051'),
  YAML: L('YAML', '#cb171e'),
  TOML: L('TOML', '#9c4221'),
  XML: L('XML', '#0060ac'),
  SQL: L('SQL', '#e38c00'),
  Dart: L('Dart', '#00b4ab'),
  Lua: L('Lua', '#5060e8'),
  Elixir: L('Elixir', '#6e4a7e'),
  Haskell: L('Haskell', '#5e5086'),
  Scala: L('Scala', '#c22d40'),
  Zig: L('Zig', '#ec915c'),
  Image: L('Image', '#ff7eb6'),
  Font: L('Font', '#6b7a8f'),
  Media: L('Media', '#c77dff'),
  WebAssembly: L('WebAssembly', '#654ff0'),
  Config: L('Config', '#56d4c4'),
  Text: L('Text', '#b8c2cc'),
  Lockfile: L('Lockfile', '#ff5c5c'),
  Other: L('Other', '#4a5566'),
} as const satisfies Record<string, Language>;

type LangKey = keyof typeof LANGUAGES;

const EXT: Record<string, LangKey> = {
  ts: 'TypeScript', tsx: 'TypeScript', mts: 'TypeScript', cts: 'TypeScript',
  js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript',
  json: 'JSON', jsonc: 'JSON', json5: 'JSON',
  md: 'Markdown', mdx: 'Markdown', markdown: 'Markdown', rst: 'Markdown',
  css: 'CSS', pcss: 'CSS', postcss: 'CSS', less: 'CSS', styl: 'CSS',
  scss: 'SCSS', sass: 'SCSS',
  html: 'HTML', htm: 'HTML',
  vue: 'Vue', svelte: 'Svelte',
  py: 'Python', pyi: 'Python', pyx: 'Python', ipynb: 'Python',
  rs: 'Rust', go: 'Go',
  java: 'Java', kt: 'Kotlin', kts: 'Kotlin', swift: 'Swift',
  c: 'C', h: 'C',
  cc: 'C++', cpp: 'C++', cxx: 'C++', hpp: 'C++', hh: 'C++', hxx: 'C++', mm: 'C++',
  cs: 'C#', rb: 'Ruby', erb: 'Ruby', php: 'PHP',
  sh: 'Shell', bash: 'Shell', zsh: 'Shell', fish: 'Shell', ps1: 'Shell', bat: 'Shell', cmd: 'Shell',
  yml: 'YAML', yaml: 'YAML', toml: 'TOML',
  xml: 'XML', plist: 'XML', xsd: 'XML',
  sql: 'SQL', dart: 'Dart', lua: 'Lua', ex: 'Elixir', exs: 'Elixir',
  hs: 'Haskell', scala: 'Scala', sc: 'Scala', zig: 'Zig',
  png: 'Image', jpg: 'Image', jpeg: 'Image', gif: 'Image', svg: 'Image', webp: 'Image',
  ico: 'Image', avif: 'Image', bmp: 'Image',
  mp4: 'Media', mov: 'Media', webm: 'Media', mp3: 'Media', wav: 'Media', ogg: 'Media', pdf: 'Media',
  wasm: 'WebAssembly', wat: 'WebAssembly',
  woff: 'Font', woff2: 'Font', ttf: 'Font', otf: 'Font', eot: 'Font',
  ini: 'Config', cfg: 'Config', conf: 'Config', env: 'Config', editorconfig: 'Config',
  gitignore: 'Config', gitattributes: 'Config', npmrc: 'Config', nvmrc: 'Config',
  prettierrc: 'Config', eslintrc: 'Config', babelrc: 'Config', browserslistrc: 'Config',
  txt: 'Text', csv: 'Text', log: 'Text',
  lock: 'Lockfile',
};

const FILENAMES: Record<string, LangKey> = {
  dockerfile: 'Config', makefile: 'Shell', rakefile: 'Ruby', gemfile: 'Ruby',
  license: 'Text', licence: 'Text', copying: 'Text', authors: 'Text', changelog: 'Markdown',
  'package-lock.json': 'Lockfile', 'pnpm-lock.yaml': 'Lockfile', 'yarn.lock': 'Lockfile',
  'cargo.lock': 'Lockfile', 'poetry.lock': 'Lockfile', 'composer.lock': 'Lockfile',
  'gemfile.lock': 'Lockfile', 'bun.lockb': 'Lockfile', 'go.sum': 'Lockfile',
};

/** Language of a file path, e.g. "src/a/index.tsx" → TypeScript. */
export function languageOf(path: string): Language {
  const base = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  const byName = FILENAMES[base];
  if (byName) return LANGUAGES[byName];
  const dot = base.lastIndexOf('.');
  if (dot < 0) return LANGUAGES.Other;
  const ext = base.slice(dot + 1);
  const key = EXT[ext];
  return key ? LANGUAGES[key] : LANGUAGES.Other;
}

/** "#rrggbb" → [r,g,b] in 0..1 (sRGB). */
export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
