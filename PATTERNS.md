# Juggling patterns and project notes

These are the patterns and viewer features explored in this session. Start the
viewer with `.\dev.cmd`, then open the links below. The links use
`localhost:5175`; substitute the port printed by Vite if it differs.
The published viewer is at [edcarstens.github.io/jp](https://edcarstens.github.io/jp/);
the same query parameters work there.

Unless otherwise noted, the examples use the default hand sequence `R,L`,
forearm yaw `20,-20`, 0.5 seconds per beat, and dwell `[catch, throw] = [0, 1]`.
The viewer reports ball-ball overlaps; a pattern that is valid in MHN is not
necessarily free of collisions in a particular formation.

## MHN and viewer features

- An unlabeled height targets the current row. For example,
  `[[AL,AR2,3],[AR,3,AL2]]` equals `[[AL,AR2,AL3],[AR,AR3,AL2]]`.
- Hand sequences are specified per row, for example
  `[[A,R,L],[B,L,R]]`. A group row can select individual actors and hands,
  for example `[[A,A0R,A1L,A2R]]`. Leaving the field blank defaults each
  row to `R,L`.
- Custom `juggler_positions` specify a position and either a `facing`
  direction vector or `yawDegrees`. `facing` is a direction, not a target
  point; only its horizontal components determine orientation.
- `role_permutations` remaps roles at each MHN period. For example,
  `B,C,A` makes B take A's role, C take B's, and A take C's. A throw uses
  the role mapping active at its source beat, including when it lands after
  a period boundary.
- Moving formations use a period and beat-numbered poses. Every juggler is
  required at beat 0; later poses may omit jugglers. Each juggler's poses are
  interpolated independently. Beats may be any finite fractional values,
  starting at 0 and increasing strictly below the period; they are not
  restricted to tenths. Movement and MHN periods must match when a
  role permutation is used; the viewer interpolates the end of each role's
  path to the starting pose of the next role. A movement-speed warning is
  non-blocking and currently samples only the first two role boundaries, so
  it is not a comprehensive speed or continuity check.
- Self-returns may be held automatically. In the feed below, `AR1` is a
  one-beat hold, not a self throw. A hold-validation issue encountered while
  constructing the feed was fixed.

See [README.md](README.md) for the input syntax and scheduling details.

## Clubs and camera views

- Select **Club** or use `prop=club`. The club has a black handle and knob
  and a body made of two mirrored tapered halves. The default example is a
  [three-club cascade](<https://edcarstens.github.io/jp/?prop=club>).
- Self throws complete one spin in mirrored vertical planes angled 45 degrees
  relative to the juggler. The right-hand release points left and the
  left-hand release points right; their spin polarities differ so both clubs
  initially rotate upward. The forearm and club align with the release plane.
- Passes complete 1.25 spins in a vertical plane straight ahead of the
  thrower rather than in the angled self-throw planes. Before a pass, the
  forearm and club dip 45 degrees and return to release. At default dwell the
  windup takes up to 0.8 beats, shortened when the club is not yet available.
  The windup is visual; flight is still ballistic.
- A caught club eases from its airborne orientation toward the forearm over
  0.25 seconds while its grip stays at the hand. The catch target accounts for
  the club's predicted orientation, and club angular damping is disabled so
  the scheduled rotations match the physics.
- `view=overhead` shows an aerial view. `view=juggler` follows the first
  juggler from behind, above, and slightly to their right; orbit controls are
  disabled in this view.

## Two-juggler three-count: clubs

Each juggler repeats **pass, self, self** with six clubs total:

```text
[[A,B3,3,3],[B,A3,3,3]]
```

With the default alternating hands, both jugglers pass right-handed on the
first pass and left-handed on the next, three beats later. Each pass lands
in the opposite hand. Passes use 1.25 spins and selves use one spin.

[Open the three-count club pattern](<http://localhost:5175/?mhn=%5B%5BA%2CB3%2C3%2C3%5D%2C%5BB%2CA3%2C3%2C3%5D%5D&prop=club>)

[Open the aerial view](<http://localhost:5175/?mhn=%5B%5BA%2CB3%2C3%2C3%5D%2C%5BB%2CA3%2C3%2C3%5D%5D&prop=club&view=overhead>)

[View from behind juggler A](<http://localhost:5175/?mhn=%5B%5BA%2CB3%2C3%2C3%5D%2C%5BB%2CA3%2C3%2C3%5D%5D&prop=club&view=juggler>)

The viewer reports a club overlap with the default formation; playback
continues, but this visualization is not collision-free.

## Shoulder stand: two jugglers passing clubs

A stands below B, with both facing the same direction. They use the
six-club three-count above; `shoulder_stand=B` widens B's stance so their
feet rest on A's shoulders.

[Open the shoulder-stand pattern](<http://localhost:5175/?mhn=%5B%5BA%2CB3%2C3%2C3%5D%2C%5BB%2CA3%2C3%2C3%5D%5D&prop=club&shoulder_stand=B&juggler_positions=%7B%22A%22%3A%7B%22position%22%3A%5B0%2C0%2C0%5D%2C%22yawDegrees%22%3A0%7D%2C%22B%22%3A%7B%22position%22%3A%5B0%2C2.04%2C0%5D%2C%22yawDegrees%22%3A0%7D%7D>)

[Open the shoulder stand on a slide](<http://localhost:5175/?mhn=%5B%5BA%2CB3%2C3%2C3%5D%2C%5BB%2CA3%2C3%2C3%5D%5D&prop=club&shoulder_stand=B&scene=slide&juggler_positions=%7B%22A%22%3A%7B%22position%22%3A%5B0%2C2.04%2C0%5D%2C%22yawDegrees%22%3A0%7D%2C%22B%22%3A%7B%22position%22%3A%5B0%2C4.08%2C0%5D%2C%22yawDegrees%22%3A0%7D%7D>)

[Open the published slide example](<https://edcarstens.github.io/jp/?mhn=%5B%5BA%2CB3%2C3%2C3%5D%2C%5BB%2CA3%2C3%2C3%5D%5D&prop=club&shoulder_stand=B&scene=slide&juggler_positions=%7B%22A%22%3A%7B%22position%22%3A%5B0%2C2.04%2C0%5D%2C%22yawDegrees%22%3A0%7D%2C%22B%22%3A%7B%22position%22%3A%5B0%2C4.08%2C0%5D%2C%22yawDegrees%22%3A0%7D%7D>)

The viewer reports a club overlap for this formation, and it does not check
for clubs crossing the jugglers' bodies. The shoulder stand is a visual pose
rather than a balance simulation; the slide is scenery only. Its platform is
at height 2, and the example positions A at height 2.04 and B at 4.08.

## The Weave: four jugglers

A is a stationary feeder. B, C, and D move through the formation: the
center juggler moves toward A and catches a pass slightly beyond center,
continuing outward rather than stopping. The jugglers pause at the sides.
The first four exchanges are with C, D, B, and C; the role permutation
continues the sequence. This example uses 12 balls.

**Final moving example:**
[Open the Weave](<http://localhost:5175/?mhn=[[A,C3,3,D3,3,B3,3,C3,3],[B,3,3,3,3,A3,3,3,3],[C,A3,3,3,3,3,3,A3,3],[D,3,3,A3,3,3,3,3,3]]&role_permutations=A,C,D,B&juggler_positions=%7B%22period%22:8,%22poses%22:[%7B%22beat%22:0,%22jugglers%22:%7B%22A%22:%7B%22position%22:[0,0,3.5],%22facing%22:[0,0,-1]%7D,%22B%22:%7B%22position%22:[-2.5,0,0],%22facing%22:[2.5,0,3.5]%7D,%22C%22:%7B%22position%22:[0,0,0],%22facing%22:[0,0,3.5]%7D,%22D%22:%7B%22position%22:[1,0,0],%22facing%22:[-1,0,3.5]%7D%7D%7D,%7B%22beat%22:1,%22jugglers%22:%7B%22C%22:%7B%22position%22:[0,0,0.4],%22facing%22:[0,0,3.1]%7D%7D%7D,%7B%22beat%22:2.5,%22jugglers%22:%7B%22B%22:%7B%22position%22:[-2.5,0,0],%22facing%22:[2.5,0,3.5]%7D,%22D%22:%7B%22position%22:[2.5,0,0],%22facing%22:[-2.5,0,3.5]%7D%7D%7D,%7B%22beat%22:3,%22jugglers%22:%7B%22C%22:%7B%22position%22:[-0.5,0,0.8],%22facing%22:[0.5,0,2.7]%7D%7D%7D,%7B%22beat%22:4,%22jugglers%22:%7B%22B%22:%7B%22position%22:[0,0,-0.8],%22facing%22:[0,0,4.3]%7D,%22C%22:%7B%22position%22:[-0.8,0,0.8],%22facing%22:[0.8,0,2.7]%7D%7D%7D,%7B%22beat%22:5,%22jugglers%22:%7B%22B%22:%7B%22position%22:[0,0,0.4],%22facing%22:[0,0,3.1]%7D,%22D%22:%7B%22position%22:[2.5,0,0],%22facing%22:[-2.5,0,3.5]%7D%7D%7D,%7B%22beat%22:7,%22jugglers%22:%7B%22B%22:%7B%22position%22:[0.5,0,0.8],%22facing%22:[-0.5,0,2.7]%7D,%22C%22:%7B%22position%22:[-2,0,0],%22facing%22:[2,0,3.5]%7D,%22D%22:%7B%22position%22:[1,0,-0.8],%22facing%22:[-1,0,4.3]%7D%7D%7D]%7D>)

The link contains the following MHN and role permutation:

```text
mhn = [[A,C3,3,D3,3,B3,3,C3,3],
       [B,3,3,3,3,A3,3,3,3],
       [C,A3,3,3,3,3,3,A3,3],
       [D,3,3,A3,3,3,3,3,3]]
role_permutations = A,C,D,B
```

Its decoded `juggler_positions` parameter is:

```json
{
  "period": 8,
  "poses": [
    { "beat": 0, "jugglers": {
      "A": { "position": [0,0,3.5], "facing": [0,0,-1] },
      "B": { "position": [-2.5,0,0], "facing": [2.5,0,3.5] },
      "C": { "position": [0,0,0], "facing": [0,0,3.5] },
      "D": { "position": [1,0,0], "facing": [-1,0,3.5] }
    } },
    { "beat": 1, "jugglers": {
      "C": { "position": [0,0,0.4], "facing": [0,0,3.1] }
    } },
    { "beat": 2.5, "jugglers": {
      "B": { "position": [-2.5,0,0], "facing": [2.5,0,3.5] },
      "D": { "position": [2.5,0,0], "facing": [-2.5,0,3.5] }
    } },
    { "beat": 3, "jugglers": {
      "C": { "position": [-0.5,0,0.8], "facing": [0.5,0,2.7] }
    } },
    { "beat": 4, "jugglers": {
      "B": { "position": [0,0,-0.8], "facing": [0,0,4.3] },
      "C": { "position": [-0.8,0,0.8], "facing": [0.8,0,2.7] }
    } },
    { "beat": 5, "jugglers": {
      "B": { "position": [0,0,0.4], "facing": [0,0,3.1] },
      "D": { "position": [2.5,0,0], "facing": [-2.5,0,3.5] }
    } },
    { "beat": 7, "jugglers": {
      "B": { "position": [0.5,0,0.8], "facing": [-0.5,0,2.7] },
      "C": { "position": [-2,0,0], "facing": [2,0,3.5] },
      "D": { "position": [1,0,-0.8], "facing": [-1,0,4.3] }
    } }
  ]
}
```

The initial static version used the same feed with a six-beat MHN:
[Open static Weave](<http://localhost:5175/?mhn=[[A,C3,3,D3,3,B3,3],[B,3,3,3,3,A3,3],[C,A3,3,3,3,3,3],[D,3,3,A3,3,3,3]]&juggler_positions=%7B%22A%22:%7B%22position%22:[0,0,3.5],%22facing%22:[0,0,-1]%7D,%22B%22:%7B%22position%22:[-2.5,0,0],%22facing%22:[2.5,0,3.5]%7D,%22C%22:%7B%22position%22:[0,0,0],%22facing%22:[0,0,1]%7D,%22D%22:%7B%22position%22:[2.5,0,0],%22facing%22:[-2.5,0,3.5]%7D%7D>).

## Two-count / three-count feed: three jugglers

A feeds B and C; B is to C's right as they face A. B passes in two-count
and C in three-count. C alternates throwing hands but always passes to A's
right hand. A catches passes from B and C simultaneously every six beats.
Separate `AL` and `AR` rows express the feeder's hands. These examples use
nine balls.

### Default teaching pattern

The final example has A pass a 4 to B and a 4 to C, as well as 3s. A
holds with the right hand on the simultaneous catch beat; there is no
simultaneous pass.

```text
[[AL,0,B4,0,C3,0,C4],
 [AR,B3,0,0,AR1,B3,0],
 [B,AL3,3,AL3,3,AL3,3],
 [C,AR3,3,3,AR3,3,3]]
```

[Open the default 2-count / 3-count feed](<http://localhost:5175/?mhn=%5B%5BAL%2C0%2CB4%2C0%2CC3%2C0%2CC4%5D%2C%5BAR%2CB3%2C0%2C0%2CAR1%2CB3%2C0%5D%2C%5BB%2CAL3%2C3%2CAL3%2C3%2CAL3%2C3%5D%2C%5BC%2CAR3%2C3%2C3%2CAR3%2C3%2C3%5D%5D&juggler_positions=%7B%22A%22%3A%7B%22position%22%3A%5B0%2C0%2C3.5%5D%2C%22facing%22%3A%5B0%2C0%2C-1%5D%7D%2C%22B%22%3A%7B%22position%22%3A%5B-1.5%2C0%2C0%5D%2C%22facing%22%3A%5B1.5%2C0%2C3.5%5D%7D%2C%22C%22%3A%7B%22position%22%3A%5B1.5%2C0%2C0%5D%2C%22facing%22%3A%5B-1.5%2C0%2C3.5%5D%7D%7D>)

In practice a small startup pass from A to B is used. This link starts
directly in the repeating pattern and does **not** encode a separate startup
sequence.

### Other feed variations

- The first working variation used continuous 4s from A's left hand to B,
  3s from A's right hand to C, and one simultaneous pass with different
  heights:

  ```text
  [[AL,0,B4,0,B4,0,B4],
   [AR,C3,0,0,C3,0,0],
   [B,AL3,3,AL3,3,AL3,3],
   [C,AR3,3,3,AR3,3,3]]
  ```

  [Open the simultaneous-pass variation](<http://localhost:5175/?mhn=%5B%5BAL%2C0%2CB4%2C0%2CB4%2C0%2CB4%5D%2C%5BAR%2CC3%2C0%2C0%2CC3%2C0%2C0%5D%2C%5BB%2CAL3%2C3%2CAL3%2C3%2CAL3%2C3%5D%2C%5BC%2CAR3%2C3%2C3%2CAR3%2C3%2C3%5D%5D&juggler_positions=%7B%22A%22%3A%7B%22position%22%3A%5B0%2C0%2C3.5%5D%2C%22facing%22%3A%5B0%2C0%2C-1%5D%7D%2C%22B%22%3A%7B%22position%22%3A%5B-1.5%2C0%2C0%5D%2C%22facing%22%3A%5B1.5%2C0%2C3.5%5D%7D%2C%22C%22%3A%7B%22position%22%3A%5B1.5%2C0%2C0%5D%2C%22facing%22%3A%5B-1.5%2C0%2C3.5%5D%7D%7D>).
- A no-simultaneous-pass variation holds `AL1`, then makes consecutive
  left-hand passes to B. It is more awkward for the feeder. To avoid a
  viewer-reported collision, set **throw dwell** to `0.2` and **forearm
  yaw** to `45,-45`, then press **Play pattern**:
  [Open the left-hand-hold variation](<http://localhost:5175/?mhn=%5B%5BAL%2C0%2CB4%2C0%2CAL1%2CB3%2CB4%5D%2C%5BAR%2CC3%2C0%2C0%2CC3%2C0%2C0%5D%2C%5BB%2CAL3%2C3%2CAL3%2C3%2CAL3%2C3%5D%2C%5BC%2CAR3%2C3%2C3%2CAR3%2C3%2C3%5D%5D&juggler_positions=%7B%22A%22%3A%7B%22position%22%3A%5B0%2C0%2C3.5%5D%2C%22facing%22%3A%5B0%2C0%2C-1%5D%7D%2C%22B%22%3A%7B%22position%22%3A%5B-1.5%2C0%2C0%5D%2C%22facing%22%3A%5B1.5%2C0%2C3.5%5D%7D%2C%22C%22%3A%7B%22position%22%3A%5B1.5%2C0%2C0%5D%2C%22facing%22%3A%5B-1.5%2C0%2C3.5%5D%7D%7D>).
- Another familiar variation uses `AL` for `C3`, `AR` for `B3`, and
  `AR1` for the hold:
  [Open the right-hand-hold variation](<http://localhost:5175/?mhn=%5B%5BAL%2C0%2CB4%2C0%2CC3%2C0%2CB4%5D%2C%5BAR%2CC3%2C0%2C0%2CAR1%2CB3%2C0%5D%2C%5BB%2CAL3%2C3%2CAL3%2C3%2CAL3%2C3%5D%2C%5BC%2CAR3%2C3%2C3%2CAR3%2C3%2C3%5D%5D&juggler_positions=%7B%22A%22%3A%7B%22position%22%3A%5B0%2C0%2C3.5%5D%2C%22facing%22%3A%5B0%2C0%2C-1%5D%7D%2C%22B%22%3A%7B%22position%22%3A%5B-1.5%2C0%2C0%5D%2C%22facing%22%3A%5B1.5%2C0%2C3.5%5D%7D%2C%22C%22%3A%7B%22position%22%3A%5B1.5%2C0%2C0%5D%2C%22facing%22%3A%5B-1.5%2C0%2C3.5%5D%7D%7D>).
- The user's trademark variation follows the beat-4 simultaneous pass
  with another simultaneous pass at beat 6, adding `C4`. It was discussed
  but not yet notated or tested as a complete pattern.

## The Feast

Jugglers feed around the circle and throw a self when they reach themselves.
With an odd number of jugglers, one juggler throws a self on each pass beat
and the others exchange in pairs. With an even number, pass beats alternate
between all jugglers exchanging and two opposite jugglers throwing selves
while the others exchange.

### Five jugglers

The self rotates **D, B, E, C, A** on pass beats. All versions use 15 balls
and `role_permutations=D,E,A,B,C`.

- [Four-count: pass, self, self, self](<http://localhost:5175/?mhn=[[A,B3,3,3,3],[B,A3,3,3,3],[C,E3,3,3,3],[D,3,3,3,3],[E,C3,3,3,3]]&role_permutations=D,E,A,B,C>)
- [Two-count: pass, self](<http://localhost:5175/?mhn=[[A,B3,3],[B,A3,3],[C,E3,3],[D,3,3],[E,C3,3]]&role_permutations=D,E,A,B,C>)
- [One-count: pass every beat](<http://localhost:5175/?mhn=[[A,B3],[B,A3],[C,E3],[D,3],[E,C3]]&role_permutations=D,E,A,B,C>)

### Seven jugglers

Initially A exchanges with G, B with F, and C with E, while D throws a
self. The self rotates **D, A, E, B, F, C, G**. The one-count uses 21 balls:

[Open the seven-juggler Feast](<http://localhost:5175/?mhn=[[A,G3],[B,F3],[C,E3],[D,3],[E,C3],[F,B3],[G,A3]]&role_permutations=E,F,G,A,B,C,D>)

### Six jugglers

The all-pass beat has exchanges A-F, B-E, and C-D. On the next beat,
A and D throw selves while B-F and C-E exchange. The self pairs rotate
**A-D, B-E, C-F**, with an all-passing beat between each. A two-beat MHN
and role permutation express this 18-ball pattern:

[Open the six-juggler Feast](<http://localhost:5175/?mhn=[[A,F3,3],[B,E3,F3],[C,D3,E3],[D,C3,3],[E,B3,C3],[F,A3,B3]]&role_permutations=B,C,D,E,F,A>)

## Follow-up ideas

- Introduce startup and ending sequences, especially for excited-state
  patterns. The 2-count / 3-count feed uses a small startup pass in practice.
- Explore the double-simultaneous-pass feed, a moving version, and a
  four-juggler version.
- Continue exploring Feasts with larger groups; festivals may have around
  ten jugglers in a circle.

## Publishing and validation

- GitHub Free supports one user Pages site and one project site per public
  repository. This project is published at
  [edcarstens.github.io/jp](https://edcarstens.github.io/jp/).
- The first deployment served the Vite source directly. Its
  `/src/main.js` URL returned 404 under the project site, and source imports
  also require Vite's build step. The fix builds `dist` with relative asset
  paths (`base: './'` in [vite.config.js](vite.config.js)).
- In repository **Settings > Pages**, choose **GitHub Actions** as the source.
  The [Pages workflow](.github/workflows/pages.yml) installs dependencies, runs
  tests, builds, and deploys on pushes to `main` or manual runs.
- The production build was verified at the `/jp/` path, including its
  scheduler worker, and the published club viewer was checked in a browser.
  The last full test run in this session passed 66 tests and the build passed.
