# Cake Three (#551): the builder's log

The strawberry cake (35) built again with three.js, as scene 42. Times are EET, 21 Dec 2026, from `date` on the Mac.
Every three.js mistake is listed under "Mistakes" as it happened: what I wrote, what happened, the fix. Small ones too.

## Rounds

- **01:00** Started. Read #551, the rules, 35's look brief, HOST, knobs and controls, its maths and the host. Did not
  read 35's shaders for how to draw. I did see 35's final pass go by in a terminal listing while I read its frame
  logic; I wrote the vignette differently on purpose.
- **01:05** Vendored three r187 (`npm pack three@0.187.0` in a scratch folder, outside the repo): `three.module.js`,
  `three.core.js` and `LICENSE` into `experiments/vendor/three/`. No add-ons.
- **01:08** Chose the drawing. The scene renders into a 4x multisampled half-float `WebGLRenderTarget`. My own final
  pass (a `ShaderMaterial` with three's `tonemapping_fragment` and `colorspace_fragment` chunks, plus a vignette, the
  fade and a ±0.5/255 dither) then draws to the canvas. Why not r187's new built-in output pass (`outputBufferType`):
  it gives MSAA and tone mapping but no dither, and the skill asks for dither. The choreography (35's frame logic:
  kicks, the music's own kicks, the jump, the glide, the orbit) went into `42-cake-three-math.mjs`, so node can test
  it without GL.
- **01:09 Build, first look** (headless Chrome, muted, my own static server on 8793, later 8853). The init crashed on
  mistake 2. After the fix, the first stills: pieces, layers, rosettes, strawberries, shadows and MSAA edges all
  there. Wrong:
  - the cut faces' bands were the wrong colours on one face of each piece (mistake 3);
  - the frosting read salmon (too much pink sheen);
  - a huge pink glow behind the cake;
  - no bokeh visible.
- **Round 1 (loop).** Wound the a0 face the right way and made the faces single-sided. Sheen 0.6 → 0.25. Bokeh ring
  moved out from 8-12 to 15-20 units.
  Saw: the layers right (sponge, cream, jam); the pink glow still there; still no bokeh.
- **Round 2 (loop).** I took the glow for the table reflecting the environment's pink panel: made the table rougher,
  lowered its environment gloss, and gave the room fog so the table has no edge. The bokeh went low and far, beyond the
  table (with the camera looking down, everything behind the cake was table).
  Saw: the glow still there; one bokeh disc visible.
- **Round 3 (loop).** The glow was the pink rim light's specular on the glossy table, seen from behind the cake
  (mistake 5). The table became `MeshLambertMaterial` (no specular). The bokeh moved into the thin band at the top of
  the frame where the room shows, and there are more of them, with softer edges.
  Saw: the table glare gone, but with it the plum room. It had been the glare all along, and now the room is almost
  black. The plate still carries a pink glare. The bokeh are there, but only along the top edge, small and hard.
  That was the third round; I stopped, as the skill says. What still looks wrong is in the PR.
- **01:12** The dispose check in node and then in real Chrome (mistake 4). After the tracker, every GL object is freed
  and 35 draws on the same context after 42.
- **01:14** Tests (`qa/runner/test/cake42.test.mjs`, 8 tests): green on the first run. Catalogue and still made.
- **01:16** Experiment file written and validated. Two variants run the old cake on the box for the table.

## Mistakes

1. **PCFSoftShadowMap (caught before running).** I meant to write `renderer.shadowMap.type = PCFSoftShadowMap`, as
   in older three. In r187 the constant is still exported, but `WebGLShadowMap` warns "PCFSoftShadowMap has been
   removed. Using PCFShadowMap instead." I found it by grepping the vendored file before writing the line. Fix:
   `PCFShadowMap`, with `shadow.radius` for the softness.
2. **`WebGLRenderTarget` has no `userData`.** I wrote `target.userData.scale = scale` to remember a target's scale, as
   if a render target were an `Object3D`. It threw "Cannot set properties of undefined (setting 'scale')" in `init`.
   The host showed it as an init error (the panic path worked). Fix: a plain `targetScale` variable.
3. **Winding plus `DoubleSide`.** I built the two cut faces of a piece with the same vertex order and gave them
   outward normals, then set `side: DoubleSide` "to be safe". One face of the two was back-facing. On a double-sided
   material three flips the normal of a back face, so that face was lit from inside and its bands came out wrong. Fix:
   wind the a0 face the other way and draw the faces single-sided.
4. **`renderer.dispose()` does not free everything.** I expected `WebGLRenderer.dispose()`, after disposing every
   geometry, material, texture and target I made, to leave nothing on the context. Against a counting stand-in
   context in node, 20 objects were left:
   - `WebGLState`'s four "empty" textures;
   - the renderer's three scratch framebuffers;
   - one program;
   - the 12 shaders of programs that were compiled (`compileAsync`) but never drawn with: three deletes a program's
     shaders only on its first use.
   In Chrome the count was 21. Fix: while the scene lives, the scene shadows the context's `create*` and `delete*`
   methods on the instance, and in `dispose` it deletes what is left and puts the methods back.
   Checked in Chrome: `getError` 0, and 35 draws on the same context after 42 is disposed.
5. **No per-object light linking.** I put the pink rim light behind the cake (as the brief says) and gave the table
   some gloss for the "reflection off the table". three lights every object with every light. The rim's specular on
   the table became a glare over a third of the frame, and I spent a round blaming the environment map. Fix: the
   table has no specular (`MeshLambertMaterial`). The plate keeps its gloss, so the plate still glares.
6. **The stand-in context, test side only.** My first stand-in answered `getExtension` with `{}` for every name.
   three then believed in `WEBGL_multisampled_render_to_texture` and called `framebufferTexture2DMultisampleEXT`,
   which threw. Fix: the stand-in has only the float extensions. Then the scene's tracker did not work on the
   stand-in, because a `Proxy` with only a `get` trap ignores properties set on it; it now returns own properties
   first, as a real context instance does.

Not mistakes, but defaults worth knowing:

- In node, three prints "KHR_parallel_shader_compile extension not supported" once; `compileAsync` still resolves.
- three applies tone mapping and the output colour space only when it renders to the canvas, never into a target. So
  the final pass must include the two chunks itself, and the scene pass stays linear.
- `setSize(w, h, false)` still writes `canvas.width`/`height`. It writes the size the host already gave, so it changes
  nothing.
