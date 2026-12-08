# Focused runs, orbcraft 0.14.2 pass (2026-12-09)

All runs on the reference Windows desktop while other site builds and browser runs shared the
CPU; every comparison alternates the two variants run by run. "Before" is `35be097`
(orbcraft 0.14.1), "after" is this pass unless stated. SwiftShader is the
`--use-angle=swiftshader` Chrome of `perf:pages`; "RTX" is the same headless Chrome with
`--use-angle=d3d11 --enable-gpu` on an NVIDIA GeForce RTX 5070 Ti, where
`KHR_parallel_shader_compile` is present (under SwiftShader it is absent).

## Desktop deck-3d, shader programs (RTX)

Long tasks of the 3D view's first second, functions sampled inside them (before):
WebGLRenderer creation, before first paint, 182–273 ms; three's synchronous program
compilation at the first full draw, 148–172 ms (130–158 ms of it in `WebGLProgram`).
Under SwiftShader a third task follows: procedural-planets' gas program warmer waits for
`LINK_STATUS` (242 ms), because without the extension nothing can be asked without waiting.

| Run | 1 | 2 | 3 | 4 | 5 | 6 | Median |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| TBT before (ms) | 100 | 57 | 95 | 94 | 72 | 105 | 94.5 |
| TBT after (ms) | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

Same build with the program gate switched off and on (4 alternating runs): first 3D frame
drawn at 652/637/683/684 ms with the gate and 690/708/561/683 ms without (medians 668 and
687). Programs created after load: 20 with the gate (compile() also queues the programs of
hidden objects, such as the catalog cloud and Saturn's ring, without waiting for them), 15
without. Script time while playing: 92/92/92 ms/s with the gate, 96/90/84 without.

Pictures (first run, 2D, 3D at rest, after a drag, after a zoom; fixed epoch): before and
after identical byte for byte on RTX and under SwiftShader, except one pixel by 1/255 after
the drag on RTX, which also differs between two runs of the same build.

## Mobile deck and deck-3d TBT (SwiftShader, 6 alternating runs)

| Route | Before (ms) | Median | After (ms) | Median |
| --- | --- | ---: | --- | ---: |
| deck | 217/169/110/21/219/0 | 139.5 | 241/146/0/8/201/150 | 148 |
| deck-3d | 376/380/412/386/337/184 | 378 | 194/278/662/251/204/201 | 227.5 |
| deck-3d (second series) | 259/277/208/284/499/389 | 280.5 | 210/271/258/657/194/138 | 234 |

Mobile deck-3d long tasks (one profiled run, 4× CPU, TBT 151 ms): seven tasks of 51–113 ms —
the Explorer's first render, WebGLRenderer creation and `setSize`, program compilation,
the body registry's decode, the scene update when ephemeris data arrives (three's vector
and matrix code, 41 ms; `TrajectoryCanvas3D`, 7 ms) and garbage collection. No one
function dominates.

## Other regressions of the three-run table (6 alternating runs)

| Route | Before TBT (ms) | Median | After TBT (ms) | Median |
| --- | --- | ---: | --- | ---: |
| deck-3d desktop | 353/434/465/396/44/446 | 415 | 469/402/410/247/240/164 | 324.5 |
| elements mobile | 219/280/237/615/679/327 | 303.5 | 64/226/226/305/360/55 | 226 |
| elements desktop | 114/97/66/72/567/83 | 90 | 123/100/81/220/518/81 | 111.5 |

Desktop timeline LCP is bimodal in both builds: 1208/436/1216 ms before, 1224/412/404 after.

## Desktop catalog: the plot's WebGL context after the first frame (SwiftShader)

Same build, context created at mount (A) or in `requestIdleCallback` after the first frame
(B, timeout 500 ms), 6 alternating runs; cold is a fresh browser, warm follows the timeline
page in the same browser. "Chart" is the first successful draw.

| Variant | TBT (ms) | Median | FCP | LCP | Chart (ms) | Median |
| --- | --- | ---: | ---: | ---: | --- | ---: |
| A cold | 0/0/14/0/0/0 | 0 | 632 | 1032 | 747/821/982/727/747/737 | 747 |
| B cold | 245/0/0/0/0/0 | 0 | 680 | 948 | 936/964/1050/957/984/1104 | 984 |
| A warm | 253/209/208/221/271/201 | 221 | 196 | 680 | 734/698/726/710/765/658 | 726 |
| B warm | 259/267/259/282/74/259 | 259 | 176 | 668 | 746/747/728/773/728/745 | 746 |

Not adopted: cold, the chart appears 237 ms later with the same TBT; warm, TBT is higher.

## Mobile catalog LCP

The largest paint is the dataset card's paragraph ("Summary counts match the manifest…",
about 1.8 s), drawn after `catalog-summary.json`; the first rows appear at about 2.6 s and
are not the LCP element. Extra preloads from the inline head script (same build, switch;
5 alternating runs each, medians):

| Variant | LCP cold | LCP warm | Rows cold | Rows warm | TBT cold |
| --- | ---: | ---: | ---: | ---: | ---: |
| none | 1808 | 1852 | 2606 | 2668 | 65 |
| + summary | 1812 | 1708 | 2739 | 2620 | 32 |
| summary only (second series) | 1784 | 1784 | 2676 | 2647 | 47 |
| + summary + mobile sample (911 kB) | 2028 | 1984 | 1955 | 1946 | 87 |

Not adopted: the summary preload changes nothing measurable, and the sample preload brings
the rows 0.7 s earlier but makes LCP 0.2 s later.

## Global search (Node, 3 alternating runs)

Per query over 888 entries, the 0.14.1 private-use phrase fold on orbcraft 0.14.1 against
`phrase: true` on 0.14.2: English 63.2/62.0/59.0 → 38.7/39.9/40.2 µs (medians 62.0 → 39.9),
Chinese 55.2/56.3/57.4 → 33.1/33.0/35.6 µs (56.3 → 33.1). On 0.14.2 both ways of matching
a phrase cost the same (39.4 and 38.7 µs): the gain is the library's scan.
