# Repo Metropolis

![Repo Metropolis — facebook/react as a city](docs/react.png)
<!-- screenshot placeholder: replace docs/react.png with a fresh capture or GIF of the rise animation -->

**Type any GitHub repo, fly through it as a 3D city.** Folders become districts on raised plinths, files become towers — coloured by language, taller when bigger — so you can see a codebase's shape and its bloat hotspots in seconds.

**Run it:** `npm install && npm run dev`, then open the printed URL and type `facebook/react` + Enter (or open `#facebook/react`).

## Features

- Opens on a bundled snapshot of `vitejs/vite`, slowly orbiting — never an empty state.
- Animated rise of every tower, rippling out from the centre; dark, fogged night-city look with lit windows.
- Orbit / zoom / pan, hover tooltip (path + size), click a tower to open the file on GitHub, click a plinth to zoom into that folder.
- Search highlights matching towers and dims the rest (`/` to focus). Language legend: click to toggle, double-click to solo.
- "Top 10 largest files" panel flies the camera to each file.
- Shareable URLs (`#owner/repo`), last 5 repos remembered, optional GitHub token (stored only in your browser's localStorage).
- Friendly 404 / rate-limit / empty-repo errors. Trees over 30,000 files are capped; GitHub's `truncated` flag is surfaced.

## How it works

1. Two unauthenticated calls: `GET /repos/{o}/{r}` for the default branch, then `GET /repos/{o}/{r}/git/trees/{branch}?recursive=1`.
2. `src/lib/tree.ts` folds the flat path list into a folder tree with aggregated sizes; `languages.ts` maps extensions to colours.
3. `src/lib/treemap.ts` runs a nested squarified treemap (footprint ∝ √size, height ∝ size, log-damped past the 95th percentile).
4. `src/lib/buffers.ts` packs every tower and plinth into typed arrays for two `InstancedMesh`es — never one mesh per file.
5. A patched `MeshStandardMaterial` shader animates the rise, search dimming, hover glow and windows on the GPU; no shadows or post-processing.

## Scripts

| command | what |
| --- | --- |
| `npm run dev` / `npm run build` / `npm run preview` | Vite dev server / type-check + production build to `dist/` / serve `dist/` |
| `npm test` | Vitest unit tests (treemap, tree parser, language map, buffers, GitHub client, storage) |
| `npm run perf` | Fetches the real `facebook/react` tree (~7k files) and times parse → layout → buffers (must be < 1 s) |
| `npm run fixture` | Regenerates `src/fixtures/sample.json` from a real repo tree |
| `npm run smoke` | Headless smoke test + screenshots, only if a Chrome/Chromium binary is already installed |

`perf` and `fixture` use api.github.com (set `REPO_METROPOLIS_TOKEN` to avoid rate limits) and fall back to an anonymous shallow `git clone` + `git ls-tree -l` when the API is unreachable, which yields the same path/size data.

## Deploying

`.github/workflows/pages.yml` builds and deploys to GitHub Pages on every push to `main` (`base: './'`, so any sub-path works). **GitHub Pages needs the repository to be public** (or a paid plan); on a private repo the deploy job will fail until it is made public.

## License

MIT — see [LICENSE](LICENSE).
