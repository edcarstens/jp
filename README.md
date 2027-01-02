# JP MHN+ Juggling Pattern Viewer

JP is a standalone Three.js viewer with a Rapier physics world and procedural humanoid jugglers. MHN patterns can contain multiple jugglers and rows.

## Run on Windows

```text
.\dev.cmd
```

Open the localhost URL printed by Vite. Build with `.\build.cmd`; run unit tests with `.\test.cmd`.

## Camera controls

Left-click and drag the scene to orbit the pattern: drag down for a higher
view, or left to move the camera to the right. Use the mouse wheel to zoom and
right-click and drag to pan. Orbit controls are disabled in `view=juggler` mode.

## Publish on GitHub Pages

In the repository's **Settings > Pages**, set **Source** to **GitHub Actions**. The Pages workflow builds and publishes the site on pushes to `main`, or can be run manually from the Actions tab. It publishes the built `dist` directory, not the Vite source files. For this repository, the site URL is `https://edcarstens.github.io/jp/`.

## MHN input

Enter rows as a bracketed list. Each row starts with its source label, followed by one destination-and-height token per beat. Labels and throw tokens are unquoted:

```text
[[AL, AR2, AL3], [AR, AR3, AL2]]
```

This has two rows for juggler A: left hand (`AL`) and right hand (`AR`). Each row has two beats; a token such as `AR2` means a throw of height 2 to A's right hand. All rows must have the same number of beats. Use `0` for a beat with no throw.
,
A throw height without a row label sends to the same row it is in. For example, `[[AL, AR2, 3], [AR, 3, AL2]]` is equivalent to `[[AL, AR2, AL3], [AR, AR3, AL2]]`.

Labels ending in `R` or `L` select that juggler's right or left hand. A label without either suffix identifies the juggler and alternates hands according to the default hand-sequence setting. For example, `[[A, B3, A3], [B, A3, B3]]` describes two jugglers, A and B.

The pattern can also be supplied in the URL with the `mhn` query parameter.

The viewer rejects multiplexing, rows with different periods, source-hand conflicts, colliding landing slots, and patterns whose average throw height is not a whole number. The ball count is the sum of throw heights divided by the number of beats.

Enable **catch sound** in the pattern settings for a short drum-like sound at
each catch. The tone shortens for faster beats. It can be toggled during playback
and is off by default. Add
`sound=1` to the URL to enable it initially; browsers require a click or key
press on the page before sound can start. If sound arrives after the visible
catch, increase **Sound lead** to compensate for playback delay, including
Bluetooth latency. The setting is in seconds and can be adjusted during playback.
Optionally enable **background noise** to play soft white noise continuously;
adjust its volume in the settings. This may help Bluetooth speakers that cut off
isolated catch sounds. Background noise is off by default and can be toggled
independently of catch sounds.

## Juggler positions

### Position editor

`editor.html` is an aerial view of the jugglers, showing head and arms. Open it with **Edit positions** in the viewer's pattern settings, or directly; it accepts the viewer's `mhn`, `hands`, `role_permutations`, and `juggler_positions` URL parameters.

- Drag a juggler to move, and drag the round handle to turn. Positions snap to 0.25 units and angles to 15 degrees; hold Shift to move freely. Arrow keys move and `[` `]` turn the selected juggler.
- Formation presets, **All face the center**, and exact X, Z, height, and facing fields are in the side panel.
- Turn on **Moving pattern** to set poses at chosen beats: pick a beat, then move a juggler. Paths can be straight or smooth, **Stop at this pose** makes a juggler pause there, and **Play** previews the movement. Red path segments exceed the movement speed warning limit. Dotted segments are role changes.
- **Apply** returns the result to the page that opened the editor. **Open file…** reads a `.json` file of positions, **Load from box** applies JSON typed or pasted into the text box, and **Copy JSON** and **Copy viewer link** copy the result. These work without an opener. When no `mhn` pattern is given, the loaded positions also set the juggler names.

### Format
One juggler stands at the origin. Multiple jugglers are evenly spaced around a horizontal circle, with adjacent jugglers 3.5 world units apart and each facing inward. The default order is natural label order, so numbered jugglers such as `A0`–`A4` occupy consecutive positions by index, regardless of hand-sequence order.

Custom positions can be supplied with the `juggler_positions` URL query parameter as URL-encoded JSON, keyed by the juggler labels used in the MHN pattern:

```json
{
  "A": { "position": [-1.75, 0, 0], "facing": [1, 0, 0] },
  "B": { "position": [1.75, 0, 0], "facing": [-1, 0, 0] }
}
```

`position` is `[x, y, z]`. `facing` is a `[x, y, z]` direction vector; its horizontal x/z components determine where the juggler faces. As an alternative, `yawDegrees` rotates around the vertical axis: 0 faces world +Z, and positive angles turn toward +X. Specify exactly one of `facing` or `yawDegrees`. A custom object must specify every juggler in the pattern and no others; when present, it replaces the default formation.

For a shoulder stand, `shoulder_stand=B` gives juggler B a wider leg stance; use `juggler_positions` to position the upper juggler separately. For the default avatars, putting A at `[0,0,0]` and B at `[0,2.04,0]` with the same facing places B's feet on A's shoulders. This is a visual pose, not a balance or body-collision simulation.

Add `scene=slide` for a playground slide with its top platform at `[0,2,0]`. This adds scenery only; set `juggler_positions` separately to put jugglers on the platform. For default avatars, a juggler at `[0,2.04,0]` stands on it. The slide does not affect prop physics.

For moving patterns, `juggler_positions` can instead contain a repeating list of shared pose beats and a cycle length in beats:

```json
{
  "period": 8,
  "poses": [
    { "beat": 0, "jugglers": {
      "A": { "position": [0, 0, 0], "facing": [0, 0, 1] },
      "B": { "position": [3.5, 0, 0], "facing": [0, 0, 1] }
    } },
    { "beat": 4, "jugglers": { "A": { "position": [0.5, 0, 0], "facing": [0.1, 0, 1] } } }
  ]
}
```

The first pose must be at beat 0 and specify every juggler, using the same position and orientation format as static positions. Both `period` and `beat` values must be positive finite numbers except that `beat` may be 0. Fractional beat values are allowed; for example, `2.5` is valid, with no tenth-of-a-beat restriction. Subsequent pose beats must increase strictly and be less than `period`; they may omit jugglers. Each juggler interpolates independently between their own specified poses. Without a role permutation, each returns to their first pose at the end of the period; a juggler specified only at beat 0, such as B above, stays stationary. Positions interpolate linearly, and orientations turn along the shortest horizontal rotation. Movement follows simulation time, including dwell times when calculating throw and catch positions; no walking animation is applied.

Add `"path": "smooth"` beside `period` to curve positions smoothly through the poses instead (the default is `"linear"`); orientations still turn at a steady rate between poses. With smooth paths, a juggler pose may include `"stop": true` to slow to a halt there, and a juggler also comes to rest next to any segment where they do not move.

Role permutations can be supplied with the `role_permutations` URL query parameter as bare or quoted juggler labels. For example, `B,C,A` or `[B,C,A]` remaps role A to B, role B to C, and role C to A. Quoted JSON syntax such as `["B","C","A"]` is also accepted. The permutation is applied once at the start of each new MHN period, then repeats indefinitely. Each throw uses the source and destination roles active when it is thrown, even when it lands in a later period.

When movement and a role permutation are both specified, the movement period must equal the MHN period. Pose labels identify roles: at the end of a period, each physical juggler moves to the starting position and orientation of the role they will take next. For example, with `role_permutations=B,A`, the jugglers swap their starting poses and then follow the other role's movement. The viewer automatically interpolates from each role's last specified pose to its next role's starting pose, so positions and orientations remain continuous at the boundary. A role assigned to a different juggler can therefore move even if it has no pose after beat 0. The viewer reports a non-blocking movement speed warning when sampled role-boundary velocity exceeds 2.5 scene units per second.

The hand sequence is a bracketed list of rows, with each row beginning with an MHN row label. For example, `[[A, R, L], [B, L, R]]` gives rows A and B different sequences. A simple hand entry is `R` or `L`. For a group row such as `A`, actor-specific entries can be used: `[[A, A0R, A1L, A2R, A3L, A4R, A0L, A1R, A2L, A3R, A4L]]`. At beat `i`, the sequence row matching that MHN row selects the source hand; a throw of height `h` lands on that destination row's sequence entry `(i + h) % sequence length`. MHN row label `A` matches juggler IDs `A0` through `A4`, so a row can describe throws by the whole group while the sequence selects each actor.

Set the `hands` URL query parameter to supply the hand sequence at startup, for
example `?mhn=%5B%5BA%2CA3%5D%5D&hands=%5B%5BA%2CL%2CR%5D%5D`.
If omitted or empty, the viewer uses its default hand sequence. Invalid
sequences are reported in the pattern status, just as when entered in the GUI.

Self-returns are automatically held when that hand has no intervening throw or catch before the scheduled return. Enable **Force throws instead of automatically holding self-returns** (`throwHolds`) to make those returns ballistic throws instead. Holds still count toward the ball count using their original heights. Increasing `dwell_throw` also spreads the throw preparation and follow-through motions over more beats; catch preparation continues to follow the catch timing. For balls, forearm yaw is entered in degrees as a repeating sequence, for example `[0, 35, 10]`; angles apply to consecutive beats and repeat, while each catch pose mirrors that beat's release yaw. The default is `[20, -20]`. Clubs instead use fixed forearm angles aligned with their release directions. One beat defaults to 0.5 seconds and can be changed in the viewer. Dwell controls are measured in beats and default to `[dwell_catch, dwell_throw] = [0, 1]`.

For a ballistic throw in beat `i` with height `h`, its scheduled launch is `(i + dwell_throw) * beatDuration`; its catch is `(i + h - dwell_catch) * beatDuration`. Its flight lasts `(h - dwell_catch - dwell_throw) * beatDuration`. Dwell values must be non-negative. If the configured dwell values leave no flight time for a throw, the viewer reduces the larger dwell for that throw to 70% of the time remaining after the smaller dwell. For example, height 1 with `[dwell_catch, dwell_throw] = [0, 1]` uses `[0, 0.7]`. Other throws keep their configured values, and the pattern status reports any adjustment. If even the smaller dwell is at least the throw height, the viewer reports an error instead. Holds do not launch or schedule a catch.

The viewer can render balls or clubs. Select **Club** in the pattern settings or add `&prop=club` to the URL. Clubs have a body made of two mirrored tapered halves, a handle, and a knob. A held club follows the forearm and points forward when the arm is at rest. After a catch, its orientation eases toward the forearm over 0.25 seconds while the handle remains at the hand. Before a pass, the forearm and club dip 45 degrees downward and return to the release pose; the windup takes up to 0.8 beats at the default throw dwell, scales with longer dwell, and is limited by when the club becomes available. This is an animation, with the flight still scheduled ballistically. Self throws rotate in angled vertical planes: height 1 has zero rotations, height 3 has one, and each higher height adds one. Height-2 selves are often holds; if thrown, they rotate once. Same-hand self throws release 15 degrees outward from forward; opposite-hand self throws retain the 45-degree inward release angle. Passes spin in a vertical plane straight ahead of the thrower: heights 1 and 2 use 0.25 rotations, height 3 uses 1.25, and each higher height adds one. Club throws use the same MHN height and dwell scheduling as balls. At release, the club and forearm align with the spin plane.

Use **Club rotations by height** to override rotation counts with a JSON object,
for example `{"3": 2, "5": 3}`. Keys are positive integer throw heights and
values are non-negative finite rotation counts for self throws. A pass at an
overridden height uses that count plus 0.25 rotations. Heights not listed retain
their existing self and pass defaults; holds remain holds. Counts whose computed
angular velocity overflows are rejected. This setting can also be supplied as
URL-encoded JSON in the `club_rotations` query parameter.

A three-club cascade is:

```text
[[A, A3]]
```

Open it with `?mhn=[[A,A3]]&prop=club`.

## Ball bounces

The optional **Bounce matrix** is JSON with one row per MHN row and one entry
per beat. Use `0` for an ordinary throw or empty beat, and
`{"bounces":1,"direction":"down","spin":[0,0,5]}` for one downward floor
bounce. For a one-ball demonstration, set MHN to `[[A, A1]]`, set dwell before
throw to `0`, and use:

```json
[[{"bounces":1,"direction":"down","spin":[0,0,5]}]]
```

Use `"bounces":2` for two floor contacts. For a five-ball force-bounce
example, use MHN `[[A, A5]]`, 0.5 seconds per beat, throw dwell `1`, and:

```json
[[{"bounces":2,"direction":"down","catchDirection":"up"}]]
```

Each entry applies on its corresponding beat, so this one-beat matrix makes
every throw a double bounce. Both impacts use the configured restitution and
friction. Two-bounce paths need enough time for both floor contacts.

Set `"direction":"up"` for a lift bounce: the ball initially travels upward,
falls to the floor, then rebounds to the scheduled catch. For a one-ball lift
demonstration, use MHN `[[A, A1]]`, 1.5 seconds per beat, throw dwell `0`, and:

```json
[[{"bounces":1,"direction":"up","spin":[0,0,5]}]]
```

`direction` may be omitted and defaults to `down`. Optionally set
`"catchDirection":"up"` or `"catchDirection":"down"` in each bounce entry to
choose whether the ball is rising or falling at the catch:

```json
[[{"bounces":1,"direction":"up","catchDirection":"down","spin":[0,0,5]}]]
```

The same launch point, catch point, and flight time can admit lift paths with
either catch direction. If the requested direction has no solution, the viewer
reports an error. A catch at the top of the rebound, with zero vertical
velocity, satisfies either choice. If `catchDirection` is omitted, the previous
automatic selection is preserved: when multiple lift paths reach the catch,
the viewer chooses the one with the smallest upward launch velocity.
`spin` may be omitted and
defaults to zero; its three numbers are initial world-axis angular velocities
in radians per second. A white marker shows when a ball is spinning. A bounce
entry forces a throw even when that self-return would otherwise be held.
Bounce entries on empty beats, clubs, and more than two bounces are not
supported. An impossible trajectory is reported rather than approximated.
When a ball is caught and immediately rethrown with zero dwell, bounce-related
flights use the same hand position for the catch and release.

The restitution control defaults to 1 and must be greater than 0 and at most
1; friction defaults to 0.2 and must be non-negative. The impact uses a
uniform solid sphere and a Coulomb-limited friction impulse that couples spin
and horizontal velocity. The rebound is solved to reach the scheduled catch
while rising or falling, with exactly the requested number of contacts at the
visible floor plane.
These settings can also be supplied as URL-encoded `bounce_matrix`,
`bounce_restitution`, and `bounce_friction` query parameters.

The default camera frames the jugglers and throws with less foreground floor. For a single juggler, it is placed slightly above and to the left of the center-facing viewpoint. Add `view=overhead` to the URL for an aerial view of a formation, or `view=juggler` for a view from behind, above, and slightly to the right of the first juggler. The juggler view follows their position and facing and disables orbit controls.

## Scheduling model

The viewer starts empty. The precalculation Web Worker creates balls on initial throws until the inferred ball count is reached, then recycles caught balls. Ball colors are distributed across the pattern's ball count, and each juggler has a distinct shirt color. Each juggler is rendered as a separate avatar. Balls are caught, held, and released at the palm near the middle-finger joint, with fingers closing around catches and opening after releases; clubs retain their wrist-based grips. Throws start and land at the sampled hand positions and follow gravity-only ballistic trajectories between any scheduled bounce and catch. Ball sensor overlaps do not change trajectories; the first ball-ball overlap is reported as an error. All throw heights use the same release and catch poses; adjust forearm yaw to choose hand movement. The worker calculates launch velocities and prepares throw, bounce, and catch events ahead of playback. It initially fills ten periods and continues as the viewer advances, never planning more than ten periods ahead. If the viewer reaches the precalculated time boundary, it pauses until the worker supplies more events.

Multiplexes are not supported.
