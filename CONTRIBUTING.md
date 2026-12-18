# Contributing to Solar Atlas

Solar Atlas welcomes focused fixes, scientific corrections, accessibility improvements, and reproducible teaching stories. Open an issue before a large architectural or data-format change so the scientific and delivery contracts can be agreed first.

## Local setup

Use Bun 1.4 to install dependencies and run scripts; Vite and the type checker still run on Node.js 22.13+ (22.x) or 24+.

```bash
bun install --frozen-lockfile
bun run dev
```

The application works with its curated major bodies when no local MPCORB release is present. Use `bun run data:lite` only when the change needs catalog data; generated releases are intentionally ignored by Git.

## Local verification

Run `bun run lint` and build the Web profile affected by the change. Use the [Vercel build guide](./docs/vercel-delivery.md) for the production profile.

For scientific changes, cite a primary source, state the model and validity range, and distinguish numerical precision from physical uncertainty. Preserve English and Chinese coverage, keyboard access, mobile behavior, and reduced-motion preferences in UI changes.

Keep named focus bodies separate from the bulk catalog point buffer. Preserve the default zero-sample-request Observation Deck and 3D-to-2D fallback.

## Native applications

Use the Go version required by `go.mod` and build the backend with `go build -mod=readonly ./cmd/solar-backend`.

Android and iOS are independent platform-native projects. The current scope is the first vertical slice for exact current-state binary tiles (`manifest → plan → tile`), not a full-feature app. There is no Capacitor Web shell or native SPK packaging. Native 3D is the default, native 2D is independent, and the iOS slice accepts an HTTPS backend, TDB Julian date, preset/custom IDs and a reference ID. iOS keeps a bounded 256 MiB verified-tile cache; manifest and plan loading remains online, so complete offline plan recovery is not implemented.

Build Android with SDK API 36 and JDK 21 using `android/gradlew -p android assembleDebug`. On Windows, use `android/gradlew.bat`. Build iOS on macOS with Xcode using `xcodebuild -project ios/App/App.xcodeproj -scheme App -sdk iphonesimulator -configuration Debug CODE_SIGNING_ALLOWED=NO build`.

Keep the [mobile](./MOBILE.md) and [privacy](./PRIVACY.md) guides synchronized with native behavior.

## Data and release boundaries

- Never commit generated MPCORB releases or raw source snapshots.
- Do not mutate an immutable release. Publish a new content-addressed dataset and update `.github/asteroid-dataset.json` only after validation.
- Application builds and datasets have separate identities. Keep both visible in Evidence and exports.
- Keep immutable catalog-sample identity separate from the locally effective point count. Share URLs may record sample and quality intent, but adaptive frame-time decisions are device-local.
- Do not label two-body or schematic output as an operational ephemeris, N-body result, risk assessment, or navigation product.

Use the issue templates for scientific correctness, data, browser compatibility, usability, or a guided-story proposal. A story proposal must define a learner question, reproducible observation sequence, primary sources, and the boundary between what the current model shows and what it cannot prove. Pull requests should be small enough to review and should explain any model, URL-schema, storage, or artifact-size change.
