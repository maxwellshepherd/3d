# Publishing

The repository is the site. GitHub Pages serves the `main` branch; no workflow and no build are needed (`.nojekyll` keeps Pages from filtering files). All addresses are relative, so it works from any folder.

## Size

GitHub Pages allows about 1 GB per site and refuses files over 100 MB. `python3 tools/check.py` prints the size of every model and what is left.

Git keeps every version of every file. A light map that is baked and committed ten times is stored ten times, so commit assets when they are final. Code changes cost nothing.

### When the space runs out

A model can live in a repository of its own and still share this engine, as long as it is served from the same address (`mshep.com/<repo>/`):

1. New repository `cabin3d` with the contents of `models/cabin/`. In its files replace `../../engine/` with `/3d/engine/` (`grep -rl '../../engine/' --include=*.js --include=*.html . | xargs sed -i 's#\.\./\.\./engine/#/3d/engine/#g'`).
2. In `models.json` here: `{ "id": "cabin", "name": "Cabin", "about": "…", "poster": "assets/poster.jpg", "base": "/cabin3d/" }`.

Do this for the next large model, not when the last megabyte is gone: two houses with full textures already take three quarters of the space. A house of its own size (300 to 400 MB) gets its own repository from the start; small ones stay here. The engine is then shared by several repositories: change it so that the published models keep working, or publish them together.

## What must never be in here

The repository is public. No photos of the real place, no drawings, no names, addresses or coordinates beyond what a page is meant to show, no bought textures. `tools/check.py` looks for image metadata, home folder paths, e-mail addresses and every word listed in the file `.private-words` beside the repository. It also names files that nothing asks for. It cannot recognise a face or a number plate in a texture: look at new textures yourself.

## Steps

1. `python3 tools/check.py`
2. the tests in [testing.md](testing.md)
3. commit, `git tag v<number>` (the next comparison starts from there) and push both
4. wait for Pages, then `cd test && node online.mjs https://mshep.com/3d` opens every model once and reports errors

Browsers keep files for ten minutes after a release. Someone who has the old page open keeps the old code until reloading.

## Old addresses

`tools/redirects/` holds the pages that take the place of `/house/` and `/hammel/`. They pass on everything after the `?` and the `#`. Saved settings (volume, look, quality) stay, because the pages use the same names in the browser's storage.
