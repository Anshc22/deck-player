// electron-builder afterPack hook: strip the software-GPU fallback binaries.
// vk_swiftshader (Vulkan software rasterizer) + dxcompiler/dxil (WebGPU shader
// compiler) are only used when no real GPU is available. Deck plays video via
// the media pipeline (<video>/embeds/hls.js) and renders DOM UI, so on any
// machine with a working GPU these are dead weight (~45MB unpacked).
// Hardware rendering (ANGLE/D3D) is untouched.
const fs = require('fs');
const path = require('path');

exports.default = async function (context) {
  try {
    const dir = context.appOutDir;
    const dead = ['vk_swiftshader.dll', 'dxcompiler.dll', 'dxil.dll'];
    for (const f of dead) {
      const p = path.join(dir, f);
      try {
        if (fs.existsSync(p)) {
          fs.unlinkSync(p);
          console.log('afterPack: stripped ' + f);
        }
      } catch (e) {
        console.log('afterPack: could not strip ' + f + ': ' + e.message);
      }
    }
  } catch (e) {
    console.log('afterPack hook failed: ' + (e && e.message));
  }
};
