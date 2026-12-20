# Aurora Rescue — Night Seaplane

[![rank](https://make.fun/badge/best-flight-game-20261220-1200/nguyenhuong74/aurora-rescue-flight-game-20261220/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200) [![reward](https://make.fun/badge/best-flight-game-20261220-1200/nguyenhuong74/aurora-rescue-flight-game-20261220/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200)


[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

An original canvas flight game. You fly a twin-float rescue seaplane through
a polar-night archipelago under the aurora borealis, answering distress
beacons: drop supply crates by parachute on a low, slow pass (lead the wind,
mind the drop window), or splash down beside a life raft and taxi the
survivors aboard, then deliver them to the lit harbour dock — which also
refuels you and patches your floats. Moving storm cells shove the plane
around with rain and lightning; a toggleable searchlight and droppable
flares help you read the dark water.

Three rescue shifts (First Light Watch, Storm Rising, Aurora Watch) add
more beacons, stronger wind and more storm cells against the clock. Full
HUD: compass tape with a beacon bug, airspeed/altitude/vertical-speed,
artificial horizon, throttle/fuel/hull bars, archipelago minimap with
beacons and storm cells, and stall / terrain / low-fuel / drop-window
warnings. Engine, wind, rain, sonar pings, splashes and chimes are all
synthesised with WebAudio. Everything is drawn and sounded in code: no
assets, no libraries, no network.

## Play

Serve the static game folder and open it in a desktop browser (fully offline):

```sh
node serve.ts        # http://localhost:8080
```

Controls: Arrow keys / WASD climb, descend and bank, mouse steers gently,
Shift/Ctrl throttle, SPACE drop a supply crate, F drop a flare,
L searchlight, C chase/high camera, P pause, R restart shift, M mute,
Enter start / next shift. Water-land gently (under 118 kt, soft sink),
taxi under 18 kt alongside a raft to pick survivors up, and take off
again past 56 kt with the nose up.

Screenshot staging: `?shot=start|play|drop|land&seed=1`.

## Entry

`main.ts` (Node 22+, standard library only) copies `game/` and
`screenshots/` to the output directory and writes `dossier.json` with the
vendored make.fun library, unchanged from the starter.
