"""Starter: a garden studio of about 60 m2. Start your own model from a copy of this folder.
Metres, x east, y north, z up. The garden lies at z = GROUND, the floor of the house at z = 0."""
from kit import *

new_scene('starter', states=('before', 'after'), near=(-9, -13.5, 8, 5), sun=(152, 47), texel=dict(indoor=.018, near=.025, far=.08))
GROUND, TOP = -.35, 2.6
rng = np.random.default_rng(3)

import materials                                                    # noqa: E402,F401  (this folder)
import garden                                                       # noqa: E402
import house                                                        # noqa: E402
import furniture                                                    # noqa: E402

house.build()
furniture.build()
garden.build()

# places to look at: standing place, compass direction (0 north, 90 east)
view('garden', 'Garden', 3.4, -11.8, GROUND, 329, -2, 'Outside', start=True)
view('deck', 'Deck', 1.6, -5.9, -.05, 296, -6, 'Outside')
view('fire', 'Fire bowl', 6.6, -10.2, GROUND, 318, -9, 'Outside')
view('pond', 'Pond', -5.6, -12.4, GROUND, 33, -9, 'Outside')
view('entrance', 'Entrance', 4.4, 6.6, GROUND, 205, 1, 'Outside')
view('living', 'Living room', -.1, 2.25, 0, 214, -9, 'Inside')
view('kitchen', 'Kitchen', -1.6, .55, 0, 312, -8, 'Inside')
view('bedroom', 'Bedroom', 1.68, -.74, 0, 112, -13, 'Inside')
view('bath', 'Bathroom', 3.6, 2.3, 0, 158, -10, 'Inside')
view('hall', 'Hall', 1.35, 1.1, 0, 32, -6, 'Inside')
