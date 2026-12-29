"""Model-making kit: see README.md. A scene.py starts with `from kit import *`."""
import numpy as np
from .geo import MATS, Obj, Rx, Ry, T, arc, frame, mat, rounded, smooth, unit
from .scene import (block, current, find, fire, footprint, light, link, mover, new_scene, obj, place, proto, room, seat, view)
from .textures import tex
from .parts import House, boards, gable_planes, gable_wall, hip_planes, planks, railing, roof, stairs, tiles, wall
from .plants import flowers, grass_tuft, hedge, rows_in, shrub, tree
from shapely.geometry import LineString, Point, Polygon, box as rectangle
from shapely.ops import unary_union
