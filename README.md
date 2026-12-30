# Fairwind

Carry cargo and passengers between ports under sail. The sea and the wind are simulated, and so is what they do to your boat.

Play it at https://ldmichae.github.io/fairwind/. Every push to `main` is built and put there.

    npm install
    npm run dev     # play at http://localhost:5173
    npm test        # physics checks, no browser needed

## Code

- `src/sim.ts`: wind, waves and boat physics. No rendering.
- `src/ocean.ts`: sea and sky. Its shader sums the same waves as `Env.water()`; change both together.
- `src/squall.ts`: what a squall looks like, outside and in.
- `src/ships.ts`: what other vessels look like.
- `src/model.ts`: the boat you see, lofted from the hull lines in `sim.ts`.
- `src/world.ts`: the map, drawn by hand or made up from a number. Islands, reefs, harbours, buoys. The ocean shader reads the same `SEA_MAP`.
- `src/almanac.ts`: the clock, and the wind, forecast, daylight, fog and tide that follow it.
- `src/job.ts`: the contract and how it ends.
- `src/logbook.ts`: distance run, and the log you keep and plot.
- `src/events.ts`: squalls, salvage and distress calls along the way. `src/sights.ts` draws them, and the lights at night.
- `src/traffic.ts`: ferries, coasters, trawlers and the patrol.
- `src/harbour.ts`: the shipping yard off each quay, and the fines for hitting things in it.
- `src/sound.ts`: waves, surf, wind, gulls, ships, sails and rigging, all synthesised. The sea is heard from the same waves you see.
- `src/career.ts`: money, reputation, repairs, the contracts on offer and the saved game (browser local storage).
- `src/land.ts`, `src/chart.ts`: the islands you see and the chart.
- `src/main.ts`: input, instruments, camera, frame loop.

## Build order

1. **Sailing sandbox** (built). Go on only if ten minutes of aimless sailing is fun.
2. **Breakage** (built). Sails tear, rigging fails, hull leaks, rudder jams, water floods in, the boat sinks. Go on only if you can tell why you sank.
3. **One full contract** (built). Two ports, a coastline, a forecast. Docking is entering the harbour slowly.
4. **The game** (built). Five ports, contracts for cargo and passengers, money, maintenance, saves.

## Decisions

- Real physics, forgiving controls (auto-trim, heading hold).
- Ports 1.5 to 3 miles apart, so 15 to 30 minutes a trip in real time.
- Sinking loses the cargo and costs a steep insurance excess. It is not permadeath.
- One sloop hull, which you shape at the start of a career: length, beam, keel depth, ballast, sail area. `build()` in `sim.ts` turns the choices into physics; there are no made-up stats, and nothing stops you launching a boat that rolls over. The boat is paid for out of your savings.
- **Speed.** Length sets hull speed, about 7.5 knots for 10 m. Light, beamy boats can plane past it in a strong wind behind the beam, unless they are loaded or leaning too far.
- **Maintenance.** Job pay is the only income, and it buys upkeep and repairs in port.
  - Sails, rigging, hull, rudder and pump each have a condition that falls with the load they carry.
  - Worn gear breaks at a lower load, so skipping upkeep is a gamble. Repairing a break costs more than maintaining the part.
  - Broken parts get a free patch in port, good for one careful trip. An insurance boat is never better than the one lost, so sinking is not a cheap refit.
  - The seed and the clock fix the weather, and the contracts stay until midnight, so reloading cannot reroll them. Waiting changes both, for a crown an hour.
  - There is always a poor, easy job on offer, so a broke player with a tired boat is never stuck.
- **Something every three minutes or so.** A squall to dodge or reef for, salvage to pick up, or a yacht to rescue, all optional detours against the clock. Nothing announces them, on screen or on the chart: keeping a lookout is the skipper's job. A squall is a bank of dark cloud trailing rain, with lightning in the stronger ones (for show: it never strikes the boat), a yacht in trouble sends up red flares, and salvage flies an orange flag.
- **Navigation is part of the game.** By default the chart never shows where you are, and nothing else on screen gives it away: you have a compass, a log, a clock and landmarks. Showing your position is a choice made once, when a career starts.
- **The log is dead reckoning.** R records the time, heading and distance run, and joins the entries up on the chart. It starts afresh at each quay and knows only the compass and the speed through the water, so tide and leeway put it wrong, and the plot stops at your last entry.
- **The bottom is there to be read.** Banks, gaps and lone unmarked rocks lie across most of the direct lines. The chart's figures are the shallowest water nearby and there is no rise of tide, so what it says can be trusted.
- **Traffic never gives way**, apart from the patrol when it is chasing you. Not what the rule book says, but more fun. Ships carry proper lights at night.
- **Harbours are crowded.** Moored craft lie scattered round each berth from shore to shore, with one winding way in about 30 m wide, and two working boats cross it. The layout changes with the clock, but a restart meets the same one.
  - Any contact costs 20 crowns plus about 10 for each knot, settled with the contract, and can damage the hull. While just sailing it costs nothing.
  - With no sail up you can row, at about 3.5 knots in a calm and hardly at all into a gale. It works after losing the mast, too.
- **Sail handling takes time.** Reefing, hoisting and dropping are orders that take someone's hands. Alone, that is one sail at a time, and none while you pump or steer. In a light wind everything comes down in about 33 seconds, walking included. Wind, waves, heel and a sail full of wind each slow the work, up to ten times over, so letting the sheets out first pays, though a sail left flapping in a gale tears. Nothing moves while she lies past 60°. X stops the work part way, leaving the sail as it is and everyone free for something more urgent.
- **Crew** are a number, with no names or skills: up to 1 deckhand in a boat under 8 m, 2 under 12 m, 3 above. They buy safety more than time.
  - Two, three and four pairs of hands, you included, are 1.6, 2 and 2.3 times as fast as one on the same sail. Two deckhands can share out both sails, or one can pump meanwhile. A second pair of oars tells most against the wind.
  - **Someone has to be at the tiller to steer.** Deckhands take the other jobs first. Alone, you leave the tiller to do them and the rudder trails until you have walked back. A or D calls you back, and the job waits.
  - **K locks the tiller**, and you become one more pair of hands until you steer again. The rudder stays where it was, or at its recent average if you were holding a heading. She wanders about 10° in half a minute in a light wind, and much further in a strong one. You have to be at the tiller to lock it.
  - Everyone walks to their work, slower when she leans or the sea is up. You are the one in yellow.
  - **Deckhands can go overboard** past 30° of heel, in heavy water, or when a crash gybe swings the boom over whoever is at the mast. The cockpit is ten times safer. You never go, or there would be nobody to turn back.
  - To rescue one, stop within 5 m, below 2.5 knots, for 2 seconds. They last 3 to 7 minutes, less in big seas. Losing one costs 150 crowns and 12 reputation. If the boat sinks, everyone takes to the raft.
  - Each earns 2 crowns a minute at sea, about 40 a trip, even if it fails. Waiting in port is free. Sailing alone always stays possible.
- **Contraband** is offered about one day in three and pays 2.5 times the usual rate. A patrol launch crosses most trips and ignores honest cargo.
  - It needs 20 seconds with you in view to notice you. It sees 800 m on a clear day, much less in the dark or fog, and not through islands.
  - It is faster than you, so you escape by staying out of sight for 45 seconds, putting a bank too shallow for it in between, or lasting four minutes until it gives up.
  - Being caught costs the cargo, a fine equal to the pay, and 15 reputation. During a chase you cannot restart, and giving up counts as being caught.
  - It pays only if you are caught on fewer than about three trips in ten. In simulated daytime trips, boats that ignored the patrol were caught nearly half the time, and those that ran for the shallows about one time in seven.
- **Charts.** You get work only between ports you have charts of. A career starts with charts of home and the nearest port. Every port sells one for 150 crowns that covers the three nearest ports you lack, or the last four. Any harbour within 1.5 miles and in plain view when you tie up is added free. The chart is blank beyond the waters between the ports you know. Work to a port whose chart you just bought waits for the next contracts, so buying cannot reroll the day's. Careers from before this keep every chart.
- **Worlds.** Each new career gets one of 999 made-up worlds of 12 ports, and nobody pays for a trip over 3.5 miles. Careers from before this keep the hand-drawn map of five ports, which is world 0. The save holds only the world's number, so changing `invent()` or what it uses in `world.ts` redraws the map under saved careers. All 999 have been checked: every port can be reached in 4 m of water.
  - About half the larger islands have a peninsula, some hooked at the end. They shelter the water behind them from the ocean swell, but the tide ignores them.
  - Lighthouses show one to five flashes in white, red or green, since twelve flashes are too many to count.
- **Reputation** opens better-paid work and falls faster than it rises.
- **The ocean lies to the south-west.** Wind from there raises seas about twice as high as from anywhere else, and the islands shelter the water to their north-east. The forecast gives the wave height, and rough trips pay more. About one day in ten brings a storm, with seas of 5 to 6 m: well paid, forecast a day ahead, and usually worth waiting out. A deep, heavily ballasted boat is more likely to survive one, because it stays upright and its planking is thicker.
- **Tide** is a stream only, with no rise and fall. It bends round the islands and turns about every 15 minutes of play, which is a real tide's six hours by the clock.
- **One clock.** An hour passes every 2.5 minutes of play, and time carries on from one trip to the next. The sun is up from 6 to 20 and highest at 13, due south. The moon keeps step with the tide and runs through its phases in 31 days, and a night without it is much darker. Some mornings are foggy, never the first. Deadlines are quoted in minutes of play as well as by the clock.

Not planned: multiplayer, more boats, crew with names and skills, walking about the deck yourself, manual docking.
