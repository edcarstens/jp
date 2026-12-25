# JP MHN+ Juggling Pattern Viewer

JP is a standalone Three.js viewer with a Rapier physics world and procedural humanoid jugglers. MHN patterns can contain multiple jugglers and rows.

## Run on Windows

```text
.\dev.cmd
```

Open the localhost URL printed by Vite. Build with `.\build.cmd`; run unit tests with `.\test.cmd`.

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

## Juggler positions

One juggler stands at the origin. Multiple jugglers are evenly spaced around a horizontal circle, with adjacent jugglers 3.5 world units apart and each facing inward. The default order is natural label order, so numbered jugglers such as `A0`–`A4` occupy consecutive positions by index, regardless of hand-sequence order.

Custom positions can be supplied with the `juggler_positions` URL query parameter as URL-encoded JSON, keyed by the juggler labels used in the MHN pattern:

```json
{
  "A": { "position": [-1.75, 0, 0], "facing": [1, 0, 0] },
  "B": { "position": [1.75, 0, 0], "facing": [-1, 0, 0] }
}
```

`position` is `[x, y, z]`. `facing` is a `[x, y, z]` direction vector; its horizontal x/z components determine where the juggler faces. As an alternative, `yawDegrees` rotates around the vertical axis: 0 faces world +Z, and positive angles turn toward +X. Specify exactly one of `facing` or `yawDegrees`. A custom object must specify every juggler in the pattern and no others; when present, it replaces the default formation.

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

Role permutations can be supplied with the `role_permutations` URL query parameter as bare or quoted juggler labels. For example, `B,C,A` or `[B,C,A]` remaps role A to B, role B to C, and role C to A. Quoted JSON syntax such as `["B","C","A"]` is also accepted. The permutation is applied once at the start of each new MHN period, then repeats indefinitely. Each throw uses the source and destination roles active when it is thrown, even when it lands in a later period.

When movement and a role permutation are both specified, the movement period must equal the MHN period. Pose labels identify roles: at the end of a period, each physical juggler moves to the starting position and orientation of the role they will take next. For example, with `role_permutations=B,A`, the jugglers swap their starting poses and then follow the other role's movement. The viewer automatically interpolates from each role's last specified pose to its next role's starting pose, so positions and orientations remain continuous at the boundary. A role assigned to a different juggler can therefore move even if it has no pose after beat 0. The viewer reports a non-blocking movement speed warning when sampled role-boundary velocity exceeds 2.5 scene units per second.

The hand sequence is a bracketed list of rows, with each row beginning with an MHN row label. For example, `[[A, R, L], [B, L, R]]` gives rows A and B different sequences. A simple hand entry is `R` or `L`. For a group row such as `A`, actor-specific entries can be used: `[[A, A0R, A1L, A2R, A3L, A4R, A0L, A1R, A2L, A3R, A4L]]`. At beat `i`, the sequence row matching that MHN row selects the source hand; a throw of height `h` lands on that destination row's sequence entry `(i + h) % sequence length`. MHN row label `A` matches juggler IDs `A0` through `A4`, so a row can describe throws by the whole group while the sequence selects each actor.

Self-returns are automatically held when that hand has no intervening throw or catch before the scheduled return. Enable **Force throws instead of automatically holding self-returns** (`throwHolds`) to make those returns ballistic throws instead. Holds still count toward the ball count using their original heights. Increasing `dwell_throw` also spreads the throw preparation and follow-through motions over more beats; catch preparation continues to follow the catch timing. Forearm yaw is entered in degrees as a repeating sequence, for example `[0, 35, 10]`; angles apply to consecutive beats and repeat, while each catch pose mirrors that beat's release yaw. The default is `[20, -20]`. One beat defaults to 0.5 seconds and can be changed in the viewer. Dwell controls are measured in beats and default to `[dwell_catch, dwell_throw] = [0, 1]`.

For a ballistic throw in beat `i` with height `h`, its scheduled launch is `(i + dwell_throw) * beatDuration`; its catch is `(i + h - dwell_catch) * beatDuration`. Its flight lasts `(h - dwell_catch - dwell_throw) * beatDuration`. Dwell values must be non-negative, and every ballistic throw must retain positive flight time. Holds do not launch or schedule a catch.

## Scheduling model

The viewer starts empty. The precalculation Web Worker creates balls on initial throws until the inferred ball count is reached, then recycles caught balls. Ball colors are distributed across the pattern's ball count, and each juggler has a distinct shirt color. Each juggler is rendered as a separate avatar. Every throw starts and lands at the sampled hand positions and follows a gravity-only ballistic trajectory. Ball sensor overlaps do not change trajectories; the first ball-ball overlap is reported as an error. All throw heights use the same release and catch poses; adjust forearm yaw to choose hand movement. The worker calculates launch velocities and prepares throw/catch events ahead of playback. It initially fills ten periods and continues as the viewer advances, never planning more than ten periods ahead. If the viewer reaches the precalculated time boundary, it pauses until the worker supplies more events.

Only ordinary ballistic throws are supported; there are no bounce throws or multiplexes.
