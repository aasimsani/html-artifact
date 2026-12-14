# Conventions every diagram-stack PR follows

Repo: the repo root. Plugin: plugins/html-artifact. Skill dir (SK): plugins/html-artifact/skills/html-artifact.
Plan: research/plan-diagrams.md. Roundup: research/roundup_technical-diagrams.src.html. Dictionary: SK/references/visualizations.md.
Research notes: <scratch>/research/synthesis.md and the per-topic folders next to it.

## How the build works (read these before writing code)
- SK/scripts/build.mjs: `build(html)` lints, fills code, runs `drawDiagrams` (a `<figure class="diagram">` holding `<script type="text/diagram">` becomes SVG via scripts/diagram.mjs `renderDiagram(text, caption)` → `{svg, problems}`), binds data, then inlines only the components whose `/* enhances: selector */` header matches the page. Components live in SK/components/<name>.css/.js; a `// requires: shell` line pulls dependencies.
- Build-time rendering is the house style: renderers are pure string functions in SK/scripts/*.mjs returning `{svg|html, problems}`; problems become ✗ lines. The page must read correctly before JS runs.
- New text DSL blocks go in `<figure class="diagram"><script type="text/<kind>">…</script><figcaption>…</figcaption></figure>`, dispatched from `drawDiagrams` by script type. Keep the `text/diagram` path unchanged unless your PR is about it.
- Theme: only CSS variables (`--ink`, `--rule`, `--accent`, `--sev-*`, `--bg-elev`, `--mono` …, see SK/references/components.md). Never hex colours. Labels 12–14px mono. Nothing below 12px (verify fails on it).
- verify (SK/scripts/verify.mjs, headless Chrome via scripts/cdp.mjs) checks both themes at desktop and phone width, clipped labels, text <12px, overflow, and that text selection works on the first long `main p`.

## Accessibility baseline (every new figure)
- The SVG gets `role="img"` and `aria-label` from the figcaption (as text/diagram does).
- After the SVG, emit `<details class="alt"><summary>As text</summary>…</details>` holding a list or table generated from the same parsed data. Ishikawa/Cynefin-style figures that can't reflow at 375px show the alt content instead of the SVG on narrow screens (CSS media query in your component).
- A legend whenever line style, shape or colour carries meaning. Colour is always paired with a shape, dash or label.

## Process (strict TDD)
- RED → GREEN → REFACTOR per behaviour. Write the failing test first in plugins/html-artifact/tests/<name>.test.mjs (node:test, see tests/diagram.test.mjs and tests/helpers.mjs `doc()`/`fixture()` for patterns). Run it and see it fail for the right reason, then the least code to pass.
- Run only your own test files plus tests/diagram.test.mjs, tests/build.test.mjs, tests/lint.test.mjs, tests/visualizations.test.mjs and tests/verify.test.mjs. Do NOT run the whole suite (parallel agents share this machine's Chrome; the integrator runs the full suite).
- Plugin has no package.json and no npm dependencies. Do not add any.

## Docs
- Add SK/references/types/<kind>.md documenting the markup (follow the style of types/erd.md). Add one row to SKILL.md's references table and, if apt, one router row.
- In SK/references/visualizations.md, remove the ` · planned P<n> — today …` tail from every row your PR builds, so the row recommends your component directly. tests/visualizations.test.mjs then requires your selector/attributes to appear in components.md or types/*.md. If you choose a different name than the dictionary uses, update those rows consistently.
- Docs and comments follow finite-clause grammar: every sentence has a subject and a finite verb; no "Label: …" fragments; no colon welding two clauses; no metaphors.

## Demo page and screenshots
- Write research/demo/p<n>-<kind>.src.html: a realistic page (masthead h1 that states an answer, sections) that shows every feature of your PR. Build it with `node SK/scripts/build.mjs research/demo/p<n>-<kind>.src.html --verify` until it prints ✓. Commit the .src.html and the built .html. It will be used for PR screenshots and a final demo video.
- Screenshots: save to <scratch>/shots/p<n>/ — after shots from your branch: desktop 1280 wide light, desktop dark, phone 390 wide light, clipped to the main figures (use cdp.mjs `launch`/`open(url,{width,height,scheme})`/`screenshot(path,{selector,pad})`). Before shots: build the same demo page with the base commit's scripts (`git worktree add <scratch>/base-p<n> <base sha>` then run that worktree's build.mjs on your demo src) and shoot the same selectors. Remove that worktree after.

## Git
- You work in an isolated git worktree. Create branch `aasim/viz-p<n>-<slug>` from the current HEAD (aasim/viz-p0-dictionary) with `git switch -c`.
- Contextual Commits format: `feat(core): …` subject, then optional `intent(core):`, `decision(core): X over Y for Z`, `rejected(core): X — reason`, `constraint(core):`, `learned(core):` lines, ending with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never add Claude session links.
- Commit. Do NOT push and do NOT open a PR; the integrator stacks, pushes and opens PRs.

## Report back
Branch name, commit SHAs, files changed, test files and pass counts, the demo page path, screenshot paths (before and after), what you skipped, and any conflict-prone edits (build.mjs, diagram.mjs, SKILL.md, components.md lines).
