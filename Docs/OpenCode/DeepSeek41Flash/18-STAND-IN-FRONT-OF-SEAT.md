# 18 — Stand up on the front side of the chair (2026-12-16)

- `shared/immersiveRules.js`: each seat's `standZ` changed from `z + 1.25`
  (behind the backrest) to `z - 1.25` (in front of the chair toward the screen),
  keeping `standX = x` and `standY = 1.68`. Seated camera remains at `z - 0.08`;
  standing now leaves the player facing the screen just in front of their seat.
- Applies to desktop (`SPACE` / phone `Stand up`), VR menu `Stand up`, and the
  host-authoritative seat-denial rollback (`standUp()` in `immersive.js`).
- Seat rows are 3.4m apart and seat click boxes span `z-0.655..z+0.895`, so
  `z - 1.25` is clear of the chair and the row ahead.
- Unit test (`immersiveRules.test.js`) now asserts every seat's `standZ < seat.z`.
- Browser smoke updates:
  - PC host standing from seat 10 now finds row-1 seat 5 directly ahead under the
    center reticle (gamepad A / center-click expectation updated from seat 10 to
    seat 5);
  - guest standing from seat 2 turns 180° with mouse drag before clicking seat 2
    from the front;
  - mock WebXR right controller can carry a yaw in its fake target-ray pose;
    after VR menu `Stand up` the controller is aimed backward (`Math.PI`) to
    laser-click seat 2 behind the newly front-standing player.
- `npm test`: **94/94 pass**; browser smoke passes all checks.
- Local deploy bundle and target synced.
