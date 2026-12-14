# RNNoise speech processor

Vendored unmodified `dist/rnnoise-sync.js` from `@jitsi/rnnoise-wasm@0.2.1`.
Package: https://www.npmjs.com/package/@jitsi/rnnoise-wasm/v/0.2.1
Source: https://github.com/jitsi/rnnoise-wasm
Package integrity: `sha512-iEj77www43pS2Yq+cfLZb+hFuI7L5ccisBzzPMcOjjLsG4/LAlkD1CY58/8gc84nHdLBGmD/OPIWGnvYnXvB0A==`
File SHA256: `05a553f523d59502d133a6d05dbf1878137c9e7bcff06edf5561f7001b62f95f`

The sync build embeds the RNNoise 0.2 model and WASM; there are no runtime
downloads or uploaded audio. It is loaded only when speech isolation is requested.
`LICENSE` is the package Apache 2.0 license; `COPYING-RNNOISE` is the underlying
Xiph RNNoise license (https://github.com/xiph/rnnoise/blob/main/COPYING).
Deck's frame adapter resamples to/from 48 kHz and uses 480-sample frames.
