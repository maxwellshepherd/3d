# 3d

Houses, flats and gardens to walk through in the browser. One engine, one interface, one folder per place.

| Model | What it is | Folder |
|---|---|---|
| Carolina Surf | A 22-bedroom house on the ocean: 89 rooms and closets, elevator, pool, decks, beach | `models/carolina-surf` |
| Deck roof | A house by the water with a deck, before and after a new deck roof | `models/hammel` |
| Starter | A small studio house with a garden, made with the kit. Copy it to begin a new model | `models/starter` |

The repository is the website. There is nothing to build or install:

```
python3 serve.py          then open http://localhost:8123/
```

## What is where

```
index.html, models.json   the page where one picks a model
engine/                   everything models share
  core/                   renderer, loading, walking and flying, camera, sharpness that follows the frame rate, picture effects
  features/               parts a world is put together from: rooms, doors, mirrors, plants, water, two states, things that move
  light/                  how surfaces are lit
  worlds/                 layered.js (outdoors), rooms.js (indoors, or both)
  ui/                     the page: bar, panels, help, touch, tour, sound
  assets/, vendor/        shared recordings and sky; three.js and three-mesh-bvh
models/<id>/              index.html, model.js (all settings), assets/, and source/ when it was made with the kit
kit/                      Python and Blender tools that make a model: shapes, rooms, light, checks, packing
test/                     compares pictures, shaders, walking and speed with an older version; checks every feature
tools/                    publishing
docs/
```

## Documentation

| I want to | Read |
|---|---|
| make a new model | [docs/new-model.md](docs/new-model.md), then [kit/README.md](kit/README.md) |
| change how a model starts, looks or is operated | [docs/model-settings.md](docs/model-settings.md) |
| match a house to photographs | [docs/house-world.md](docs/house-world.md) |
| make it look real | [docs/realism.md](docs/realism.md) |
| keep it fast | [docs/performance.md](docs/performance.md) |
| use a model from my own code, or extend the engine | [docs/engine.md](docs/engine.md) |
| write the files with other tools | [docs/format.md](docs/format.md) |
| check that a change broke nothing | [docs/testing.md](docs/testing.md) |
| put it online | [docs/publishing.md](docs/publishing.md) |

Materials come from ambientCG and Poly Haven (CC0) or were made for these models; recordings are listed in [engine/assets/audio/CREDITS.md](engine/assets/audio/CREDITS.md). three.js, three-mesh-bvh and meshoptimizer are under the MIT licence, see `engine/vendor`.
