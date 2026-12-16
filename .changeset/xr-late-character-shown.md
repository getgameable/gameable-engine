---
'@gameable/xr': patch
'@gameable/core': patch
'@gameable/world': patch
---

A character that finishes loading after a phone's camera view or a headset view opens is now shown. The view hid the empty group characters are added to, and the splat layer's plain frames set only the characters already there to draw in linear light, so a character still loading when the view opened showed only her shadow.

World scenery that finishes loading during the characters-only camera view stays hidden until you leave the view.
