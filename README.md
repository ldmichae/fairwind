# Fairwind

Carry cargo and passengers between ports under sail. The sea and the wind are simulated, and so is what they do to your boat.

    npm install
    npm run dev     # play at http://localhost:5173
    npm test        # physics checks, no browser needed

## Code

- `src/sim.ts`: wind, waves and boat physics. No rendering.
- `src/ocean.ts`: sea and sky. Its shader sums the same waves as `Env.water()`; change both together.
- `src/model.ts`: the boat you see, lofted from the hull lines in `sim.ts`.
- `src/world.ts`: the map. Islands, reef, harbours, buoys. The ocean shader reads the same `SEA_MAP`.
- `src/job.ts`: the contract, its forecast and weather, and how it ends.
- `src/career.ts`: money, repairs, the contracts on offer and the saved game (browser local storage).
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
- One 10 m sloop hull, which you shape at the start of a career: beam, keel depth, ballast, sail area. `build()` in `sim.ts` turns the choices into physics; there are no made-up stats, and nothing stops you launching a boat that rolls over. The boat is paid for out of your savings.
- **Maintenance.** Job pay is the only income, and it buys upkeep and repairs in port.
  - Sails, rigging, hull, rudder and pump each have a condition that falls with the load they carry.
  - Worn gear breaks at a lower load, so skipping upkeep is a gamble. Repairing a break costs more than maintaining the part.
  - Broken parts get a free patch in port, good for one careful trip. An insurance boat is never better than the one lost, so sinking is not a cheap refit.
  - The day fixes the weather and the contracts, so reloading cannot reroll them. Waiting a day can.
  - There is always a poor, easy job on offer, so a broke player with a tired boat is never stuck.

Not planned: multiplayer, more boats, crew, walking on deck, manual docking, currents and tides.
