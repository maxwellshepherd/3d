# What makes a model look real

Collected while building the first two models, in the order in which things gave a picture away. The kit and the engine do the parts marked ●; the rest is work on the model.

## Light

- ● **Light is baked with many bounces**, in layers: open sky, bounced sun, lamps. Direct sun is live, so it has sharp edges and moves with the time of day. Never bake direct sun as well: shadows would be there twice.
- ● **Rooms are exposed one by one**, like the eye or a photographer does. Without this, rooms are either black or glaring next to a window.
- ● **White walls keep little of the tint** that wood or lawn throws at them. Uncorrected bounce makes every room orange.
- ● **Bumps react to where light comes from** indoors (direction maps). Plaster, weave and boards look flat without it.
- Lamps need a visible source, a warm colour and modest power. A lamp that lights a room at noon looks fake.
- After a change of shape, bake again. Light made for an older shape shows as black smears where things used to touch.

## Shapes

- **No sharp edges.** A real edge is 1 to 5 mm round and catches light. Use `b=` on boxes, more on furniture.
- **Things are made of parts**: a door has a frame, a gap, a handle, hinges; a deck has boards with gaps and screws; a window has a sill. Gaps matter more than ornaments.
- **Trim hides joints** in every real house: skirting, architraves, corner boards, flashing. If two materials meet with nothing between them, look at the photo again.
- **Nothing floats and nothing interpenetrates.** `kit check` finds both.
- **Two faces in one plane flicker.** Keep 2 mm between them. `kit check` finds these too.
- Cushions sag, towels fold, books lean. One or two such things per room are enough.
- Straighten furniture; people read crooked chairs as a mistake of the model.

## Materials

- ● Textures are laid out in real size. A plank is 12 to 20 cm wide, a brick 21 cm long: measure on the photo.
- **Roughness tells materials apart** more than colour does. Paint .4 to .6, plaster .9, satin wood .35 to .5, chrome .08. Vary it across the surface with a roughness map.
- Colours from photos are too saturated and carry the light of that day. Take white trim in the same photo as white. Real white paint is about 80 % (`#e8e6e0`), never `#ffffff`; black things are about 4 %.
- Repetition shows from afar: use a texture of at least 2 m for floors and 4 m for facades, or turn boards one by one.
- Wood grain runs along the board, always. End grain is darker.

## Outdoors

- **Plants carry the picture.** Many small, varied leaves with a lighter underside, a dark inside so that one cannot look through, different sizes, turns and tones. No pale fringes round leaves.
- ● Leaves let sun through, wind moves them, light is baked per plant.
- Lawn: blades near the visitor, a texture with large soft patches of colour from afar.
- The world does not end at the fence. Neighbours, trees and a horizon, simple but in the right colours.
- Haze makes distance: without it far trees look like models.

## Glass, water, mirrors

- ● Windows show the garden outside, and clear with a faint mirror image from within. Rooms need something to see through the window.
- ● One large pane can have a true mirror image (`settings.mirror`). Choose the one people stand in front of.
- ● Glossy floors mirror the room (`kind='floor'`, roughness under .75).

## Camera

- Eye height 1.6 m. Field of view about 68 degrees upright for walking, 55 to 60 for stills.
- For stills of rooms use `shift` instead of tilting the camera, so that walls stay upright.

## Judge it fairly

- Compare at the same place, lens, time of day and season. Say which differences are weather and not mistakes.
- Let somebody (or a fresh model) who has not worked on it compare 20 or more pairs, with a list of faults and not only a mark. Fix the most frequent fault, not the last one seen.
- Stop when a round gains almost nothing.
