# JP5 MHN+ Siteswap Viewer

JP5 is a standalone Three.js viewer with a Rapier physics world and the JP4 procedural humanoid. It supports one-row, non-multiplex patterns and an alternating two-hand sequence.

## Run on Windows

```text
.\dev.cmd
```

Open the localhost URL printed by Vite. Build with `.\build.cmd`; run unit tests with `.\test.cmd`.

## Pattern input

The default is the 3-ball cascade (`3`). Supported forms include:

- Siteswap digits: `561` (single-digit throws only)
- Comma-separated integers: `10,0`
- Arrays: `[5,6,1]` or `[[5,6,1]]`
- MHN+ JSON, for example `[[[[0,5]],[[0,6]],[[0,1]]]]`
- Simplified one-row MHN+ JSON: `[[[0,5],[0,6],[0,1]]]`

The pattern can also be supplied in the URL with the `mhn` query parameter. For example, `?mhn=%5B5%2C3%5D` loads and starts `[5,3]`.

Each column must have zero or one throw. A throw pair must target row 0. The viewer rejects multiplexing, multiple rows, colliding landing slots, and patterns whose average throw height is not an integer. The integer average is used as the ball count.

The hand sequence defaults to `R,L` and may be reversed to `L,R`. Forearm yaw is entered in degrees as a repeating sequence, for example `[0, 35, 10]`; angles apply to consecutive beats and repeat, while each catch pose mirrors that beat's release yaw. The default is `[20, -20]`, matching the original symmetric movement for `R,L`. One beat defaults to 0.5 seconds and can be changed in the viewer. Dwell controls are measured in beats and default to `[dwell_catch, dwell_throw] = [0, 1]`.

For a throw in pattern column `i` with height `h`, its scheduled launch is `(i + dwell_throw) * beatDuration`; its catch is `(i + h - dwell_catch) * beatDuration`. Its flight lasts `(h - dwell_catch - dwell_throw) * beatDuration`. Dwell values must be non-negative, and every positive throw must retain positive flight time. With alternating `R,L`, the default `[0,1]` makes each throw coincide with a catch in the opposite hand.

## Scheduling model

The viewer starts empty. The precalculation Web Worker creates balls on initial throws until the inferred ball count is reached, then recycles caught balls. Every throw starts and lands at the sampled hand positions and follows a gravity-only ballistic trajectory. Ball sensor overlaps do not change trajectories; the first ball-ball overlap is reported as an error. All throw heights use the same release and catch poses; adjust each forearm yaw to choose the hand movement, especially for patterns such as `[5,3]` that may collide with the default movement. The worker calculates launch velocities and prepares throw/catch events ahead of playback. It initially fills ten periods and continues as the viewer advances, never planning more than ten periods ahead. If the viewer reaches the precalculated time boundary, it pauses until the worker supplies more events.

Only ordinary ballistic throws are supported; there are no bounce throws or multiplexes.
