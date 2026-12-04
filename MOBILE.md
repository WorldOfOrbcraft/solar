# Solar Atlas native applications

> Android and iOS are independent platform-native projects. The current native scope is the first vertical slice for verified current-state tiles; it is not a full-feature or store release milestone. There is no Capacitor Web shell and native builds do not package SPK files.

[中文说明](./MOBILE-CN.md) · [Privacy](./PRIVACY.md) · [Main README](./README.md)

## Current contract

| Item | Current contract |
| --- | --- |
| Runtime | Independent native Android and iOS fronts sharing the versioned backend protocol |
| Native slice | `manifest → plan → binary state tile` loading for exact current states, with typed `Float64` state values |
| View | Native 3D is the default; native 2D is an independent fallback/view, with separate rendering budgets |
| iOS controls | User-supplied HTTPS backend, TDB Julian date, built-in presets, custom body IDs, and reference ID |
| iOS cache | Verified state tiles use a bounded 256 MiB cache; cache reuse requires matching tile identity and hashes |
| Online boundary | Initial manifest and plan loading require the HTTPS backend. Previously verified tiles may be reused; complete offline plan recovery is not implemented |
| Pages | A curated Web preview only; it is not the native full-state backend |
| Validation / release status | Android has local real-SPK HTTPS emulator UI/cache evidence on 2026-09-05. Android/iOS CI builds and cross-runtime protocol checks passed; iOS also passed the real-SPK HTTPS simulator tests linked below. The new Android runtime CI gate requires its own successful run; real-device performance and store release remain unverified |

The native slice preserves scientific provenance, epoch, units, reference frame, validity and missing-state semantics. Missing precise states remain visibly unavailable; they are not replaced by approximate positions. The native slice does not claim all-body coverage, navigation accuracy, complete ephemeris access, or full Web feature parity.

Both native clients expose the same nine source-backed presets: planets, Earth–Moon, Mars moons, Jupiter moons, Saturn moons, Uranus moons, Neptune moons, Pluto moons, and all 96 packaged SPK asteroid identities (92 Horizons snapshots plus four SB441 sources). Preset IDs are only request selections; exact or missing availability remains owned by the configured backend and its source/model evidence.

Android assembles current states directly into one final `double[]` and one
`boolean[]`, without per-component `Double` boxing or a final numeric-buffer
copy. Capacity is checked before allocation; tile identities, order, missing
flags and cancellation are checked before publishing the complete frame. The
1.5 GiB assembly estimate includes the primitive buffers, metadata references
and estimated string/object storage. It is not a process RSS cap: HTTP parsing,
cache, renderer and runtime allocations need additional headroom. The two-million
row input ceiling is not a promise of simultaneous availability or smoothness.
The Go golden test verifies every final assembled Float64 bit as well as each
decoded tile.

## Prerequisites and checks

Verified on 2026-09-05 at commit `9461362762a9f0366abea6b665554c6dc6c9bf47`: [macOS iOS job](https://github.com/WorldOfOrbcraft/solar/actions/runs/33943036884/job/101244140251) passed the Go-to-Swift golden check, malformed-payload/cache/cancellation/projection tests, and an unsigned arm64/x86_64 simulator build with Xcode 26.6. The [Android job](https://github.com/WorldOfOrbcraft/solar/actions/runs/33943036884/job/101244140351) passed its build and Java golden checks. These are historical job results for that commit, not a claim that later checkouts or the entire PR are green. Neither job launched a simulator or verified live native HTTPS rendering.

At commit `d4f622495be549e8a29ba228d230fcd92d46086d`, the [real-SPK iOS runtime job](https://github.com/WorldOfOrbcraft/solar/actions/runs/33945353295/job/101250378243) passed two XCTest cases with zero failures (50.448 seconds). The retained report records three verified Earth/Moon/Sun states, an explicit missing-ID golden, mode switching, cache reuse and background recovery. Its HTTPS ledger contains two manifests, two plans and one tile, all HTTP 200; the reload reused the verified tile. This proves the tested simulator slice, not physical-device performance, all-body coverage or complete offline operation.

Android validation is run directly from the native project with Android SDK API 36 and JDK 21:

```text
android/gradlew -p android assembleDebug
```

On Windows use `android/gradlew.bat -p android` with the same tasks. iOS validation requires macOS and Xcode:

```text
xcodebuild -project ios/App/App.xcodeproj -scheme App -sdk iphonesimulator -configuration Debug CODE_SIGNING_ALLOWED=NO build
```

These are contributor commands, not evidence that this checkout has passed them. No signing key, certificate, provisioning profile, store credential, or release account belongs in the repository. Real-device behavior, accessibility, memory pressure and store metadata require separate evidence and are not claimed here.

## Native behavior and boundaries

### Cross-runtime numerical verification

The mobile CI jobs generate binary tiles using the actual Go catalog and HTTP
handlers, then run the production Web decoder and the corresponding Java or
Swift decoder against those files. They compare all six Float64 bit patterns,
tile hashes, row ordering, manifest identities and exact/missing counts. The CI
SPK in that first check is explicitly synthetic: this proves wire interoperability, not astronomical
accuracy or live native networking.

The default synthetic fixture covers four request paths: an operational catalog
target, an operational inventory alias, an inventory audit-epoch snapshot and
an unknown ID. The first two must retain the selected SPK segment window even
when catalog summary validity is `[0,0]`; the snapshot is valid only at audit
ET 500, not throughout its wider evidence interval. The generator rejects
out-of-window exact rows, approximate or inconsistent status bits, nonfinite
states and nonzero missing-state values before publishing a golden fixture.
These cases run through the existing shared decoder checks; they do not add
real celestial coverage or establish physical accuracy.

The iOS workflow also runs `node scripts/ios-native-smoke.mjs` on macOS. This
runtime gate stages and hashes the real full SPK profile, checks an
Earth/Moon/Sun plus missing-ID golden in Go, Web and Swift, and launches the
native app through XCTest against a loopback HTTPS Go backend. It checks preset
loading, 3D/2D projection counts, online reload with verified tile-cache reuse,
background/foreground recovery, the tutorial and an unconfigured backend. It
creates a dedicated simulator and trusts a temporary CA only inside that device;
production TLS validation stays enabled. The owned device is removed afterward,
and private keys are excluded from artifacts. The owned temporary data directory
is removed after its resolved path is checked. Run from the repository
root with Node, Go, OpenSSL, Xcode and an installed iPhone simulator runtime.

Results, HTTPS request counts, logs and screenshot-bearing XCTest results are
retained under `build/ios-native-smoke/` and in the matching CI artifact. Existing
results are not overwritten. The gate passed at the exact runtime commit linked
above; later commits require their own successful run. It is not a real-device
FPS, complete offline, or full native feature-parity test. Historical evidence
remains tied to its original commit.

## Privacy and distribution

Native clients have no project account, advertising, analytics, behavioral tracking or telemetry. The iOS state-tile service sends only the user-selected HTTPS endpoint, TDB epoch, preset/custom IDs and protocol request metadata to that endpoint. The bounded tile cache is local application data. See [PRIVACY.md](./PRIVACY.md) and [PRIVACY-CN.md](./PRIVACY-CN.md).

The Android and iOS projects are not represented as published, signed, store-approved or real-device-validated applications. Signing, TestFlight, Play testing tracks, store submissions and publication require separate authorization and evidence.
