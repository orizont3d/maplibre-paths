# Contributing

Thank you for helping. Open an issue first for anything bigger than a small fix.

- Setup: `npm install`, then `npm run build`, `npm test` and `npx tsc --noEmit` must all pass. `npm run demo` starts the demo.
- Tests run without WebGL, on synthetic routes built in the test (no real-world datasets).
- The route, motion and camera functions stay pure: the same inputs give the same output, nothing reads a wall clock, nothing is kept between calls.
- An unknown value is null, never 0: a stretch of trail whose ground is not known yet is not drawn, a route with missing altitudes has none.
- No state shared between layers or maps beyond the renderer per GL context.
- Text in English (US), with a plain hyphen and no long dashes.
- Sign your commits off (Developer Certificate of Origin): `git commit -s` adds `Signed-off-by: Your Name <you@example.com>`, which says you wrote the change or have the right to submit it under the MIT license.
- Contact for conduct or security matters: alexa@maptheclouds.com.
