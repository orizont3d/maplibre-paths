# Browser testing

What to check by hand in the demo (`npm install`, then `npm run demo`, then open the address it prints). Each release or change adds a section.

## One copy of three in the demo

1. DevTools console: no "Multiple instances of Three.js being imported" warning; the object and the trail draw as before.

## US English names; a refused call changes nothing

1. Every public name is now in US English (`center`, `meters`, `color`, ...). The demo opens exactly as before: same place, same view, same colors and controls; the DevTools console shows no errors.
2. Play, pause and the slider behave as before. The refused calls (`setProgress(NaN)`, a `setRoute` that throws) are not reachable from the demo; the unit tests cover them.

## The arcs keep an explicit reduced motion setting

DevTools, Rendering panel: "Emulate CSS media feature prefers-reduced-motion" changes the system setting without a reload.

1. Tick "Reduce motion", then switch the emulation to "reduce" and back to "No emulation": the arcs stay fully drawn without heads the whole time.
2. Untick it and press Play: the heads run. While it plays, switch the emulation to "reduce" and back: the heads stay and keep moving (the box decides now, not the system).

## 0.1.0: first release

1. The map opens near Innsbruck, tilted, with the hillshade; the panel says "Ready" once loaded. The object (a small white vehicle) stands at the start of the trail, on the ground (not floating, not sunk), facing along the trail.
2. Press Play. Over 60 seconds the object travels the trail, starting and stopping gently. The blue trail draws itself behind it, exactly up to the object (no gap, no line ahead of it); the part still ahead shows as a faint white line.
3. Camera "Chase": the view sits behind and above the object, which stays near the middle of the frame. Through the bends the camera turns smoothly, a little before the object does: no jolt, no shaking, no sudden jump.
4. Camera "Follow": the object is centered a little behind the middle, the map turned to look along the trail. Camera "Free": the camera stops following; pan, rotate and zoom by hand while it plays.
5. Pause, drag the time slider back and forth: the object, the trail and the camera follow the slider exactly; going back to the same time gives the same view as before. "Back to start" puts everything at 0.
6. Three arcs leave Innsbruck for Munich, Zurich and Venice: they draw themselves in the first 6 seconds, then a bright head with a fading tail runs along each, Munich thickest, Venice thinnest. Zoom out (Free camera) to see them whole. They move only while playing; paused, the heads stand still.
7. Trail on the relief: the ribbon lies on the slopes (it does not cut through hills or float above valleys) and is hidden behind a ridge in front of it. A stretch whose terrain tiles have not loaded yet appears only when they do (never first at sea level).
8. Reduce motion: tick the box (or turn on the system setting "reduce motion" and reload). The trail is complete, the object is at the finish, the camera still, the arcs fully drawn without heads; Play, the slider and "Back to start" are disabled. Untick: all works again.
9. Keyboard only: Tab reaches Play, Back to start, the slider (arrow keys move the time), the camera list and the checkbox, each with a visible focus ring; the status line is read out after a pause or a slider change.
10. Globe: in the browser console run `map.setProjection({ type: 'globe' })`, set the camera to Free and zoom out: the arcs and the trail stay on their places on the globe. Check that the arcs do not show through the globe from its far side (a known risk to look for), and that nothing slides more than a little while zooming through 11 to 12.
11. DevTools console: no errors or warnings from the layers (WebGL shader errors would show there).
