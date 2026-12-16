---
title: Play
---

# Play the examples

The two game templates, the smallest example and the multiplayer kits, built
and hosted right here. The kits play in rooms on the hosted room server: open
**Play together**, copy the link the corner shows, and open it in two or three
more tabs (or send it to a friend).
Each one opens in a new tab as the shipping build: the game's TypeScript
compiled to a WebAssembly component, running in the wasm sandbox on a WebGPU
renderer. Nothing to install.

::: tip You need a modern browser
Any current desktop browser with WebGPU enabled. Splat worlds fall back to
WebGL where WebGPU is off. If a game shows a pink error instead of a world,
[Troubleshooting](./troubleshooting.md) has the symptom list.
:::

<div class="play-grid">

<div class="gm-card">
<h3>First-person shooter</h3>
<p>A splat arena, six animated enemies that walk at you, a hitscan weapon,
health pickups, a HUD and a win condition. The <code>fps</code> template with
zero edits.</p>
<div class="gm-chips"><span class="gm-chip">templates/fps</span><span class="gm-chip">wasm sandbox</span></div>
<p class="gm-controls">click to play · WASD move · space jump · mouse aim · LMB fire · R reload</p>
<div class="gm-actions">
<a class="gm-btn primary" href="/play/fps/" target="_blank" rel="noopener">Play</a>
<a class="gm-btn secondary" href="./start/02-first-fps">Build it yourself</a>
</div>
</div>

<div class="gm-card">
<h3>Third-person adventure</h3>
<p>A follow camera, locomotion states, a guide NPC you can talk to, and
interactables with two-choice dialogue. The <code>third-person</code> template
with zero edits.</p>
<div class="gm-chips"><span class="gm-chip">templates/third-person</span><span class="gm-chip">wasm sandbox</span></div>
<p class="gm-controls">click to play · WASD move · shift sprint · space jump · mouse orbit · E interact · 1/2 answer</p>
<div class="gm-actions">
<a class="gm-btn primary" href="/play/third-person/" target="_blank" rel="noopener">Play</a>
<a class="gm-btn secondary" href="./start/03-first-adventure">Build it yourself</a>
</div>
</div>

<div class="gm-card">
<h3>Hello world · a Gameable character</h3>
<p>A character exported from the Gameable studio, spawned by a small guest
that sends two commands and then goes quiet while the wave keeps looping. A HUD
counts the frames. What the wasm boundary looks like with nothing else in the
way.</p>
<div class="gm-chips"><span class="gm-chip">examples/wasm-hello</span><span class="gm-chip">wasm sandbox</span></div>
<p class="gm-controls">WebGPU required · nothing to press — watch the wave</p>
<div class="gm-actions">
<a class="gm-btn primary" href="/play/wasm-hello/" target="_blank" rel="noopener">Play</a>
<a class="gm-btn secondary" href="./start/01-hello-world">Export and import your character</a>
</div>
</div>

<div class="gm-card">
<h3>Visit · a character's page</h3>
<p>Where a character lives and how people visit: the page the Gameable studio publishes
for a character, at /&lt;org&gt;/&lt;slug&gt;. It takes the studio exporter's inputs (the
character, a lighter copy for phones, the place, the greeting, the mode and the
start view); here, with none, the engine's sample character in the white world.</p>
<div class="gm-chips"><span class="gm-chip">templates/visit</span><span class="gm-chip">wasm sandbox</span></div>
<p class="gm-controls">drag to look · type or talk</p>
<div class="gm-actions">
<a class="gm-btn primary" href="/play/visit/" target="_blank" rel="noopener">Play</a>
</div>
</div>

<div class="gm-card">
<h3>Action · the Drowned Gate</h3>
<p>The action template with Hollow Reign's first room rebuilt on it: choose a
hero on the turntables, cross the drowned court, cut down the risen soldiers,
through the broken doors. With the studio's heroes copied in; without them, the
engine's sample character stands in for every hero.</p>
<div class="gm-chips"><span class="gm-chip">templates/action</span><span class="gm-chip">wasm sandbox</span><span class="gm-chip">touch</span></div>
<p class="gm-controls">WebGPU required · W A S D or the thumb stick · click, J or a tap attacks</p>
<div class="gm-actions">
<a class="gm-btn primary" href="/play/action/" target="_blank" rel="noopener">Play</a>
</div>
</div>

<div class="gm-card">
<h3>Race · obstacle rounds</h3>
<p>Twelve players race above a void: gap jumps, a spinning sweeper, moving platforms and side pushers. Checkpoints catch falls; the finish line awards places. <code>npm create gameable my-game -- --template race</code>.</p>
<div class="gm-chips"><span class="gm-chip">templates/race</span><span class="gm-chip">wasm sandbox</span><span class="gm-chip">multiplayer</span></div>
<p class="gm-controls">click to play · WASD move · Space jump · mouse orbit</p>
<p class="gm-controls">with friends: open <b>Play together</b>, then <b>Copy link</b> and open it in 1 or 2 more tabs; the round starts 5 s after the second player joins</p>
<div class="gm-actions">
<a class="gm-btn primary" href="/play/race/?room=new" target="_blank" rel="noopener">Play together</a>
<a class="gm-btn secondary" href="/play/race/" target="_blank" rel="noopener">Play solo</a>
</div>
</div>

</div>

## Run them yourself

Hello world needs a character exported from the Gameable studio; the public
repository includes none. The
[export and import tutorial](./start/01-hello-world.md) brings yours in.

Every one of these is a directory in the engine checkout, and the same build you
just played is what `npm run build` in that directory produces:

```sh
npm run dev -w templates/fps            # http://localhost:5179
npm run dev -w templates/third-person   # http://localhost:5181
npm run dev -w examples/wasm-hello      # http://localhost:5180
npm run dev -w templates/visit          # http://localhost:5188
npm run dev -w templates/race           # http://localhost:5199
```

A kit's room server on your machine is `npx gameable serve --direct` in its
directory; [Make a multiplayer game](./start/05-make-a-multiplayer-game.md)
walks one from scaffold to two tabs.

[Install](./start/01-install.md) covers getting the checkout running.
