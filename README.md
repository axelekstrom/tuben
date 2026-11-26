# TubeN Online

**TubeN Online** is a browser implementation of **TubeN** — vocal tract tube modeling, acoustic transfer function calculation, formant extraction, vowel synthesis with an LF voice source and editable f₀ contour, and Figure-3-style plotting — inspired by Zhang, Song, Tu, Edlund, Beskow, & Ekström (2024), *"Modeling, synthesis and 3D printing of tube vocal tract models with a codeless graphical user interface"*, and grounded in Liljencrants & Fant (1975) and Fant (1972).

> **Scope note:** TubeN Online implements the tube model editor, acoustics engine, vowel synthesis (LF glottal source, adjustable duration 0.2–3 s, editable f₀ contour), and the **Illustrate** view (PNG export). 3D printing / STL export and formant trajectories are excluded.

## Quick Start

```bash
npm install
npm test        # Run Vitest acoustic, synthesis, and file I/O unit tests
npm run build   # Type-check and build static site into ./site/
```

The built static site in `site/` uses relative asset paths (`base: './'`) so it can be hosted at `/` or under any subpath such as `/tuben/` (e.g. GitHub Pages) with no backend server.

## How to Use

1. **Orientation:** Sections are ordered from **lips (`x = 0 cm`) → glottis (`x = L_total`)**, matching the original TubeN convention (`tuben.py`, `Fant1971.csv`, and Figures 1 & 3 of the paper).
2. **Tube Editor:**
   - **Examples:** One-click presets for **4-Tube (Table 1, `2–6–6–2 cm`)** `[a]`, `[i]`, `[u]` and **Fant (1970) Paper Models** `[a]`, `[i]`, `[u]`.
   - **Add / Remove / Alter / Obliviate:** Click any section in the schematic or section table to select it; use arrow keys (`←/→` length `±0.1 cm`, `↑/↓` area `±0.1 cm²`) or the editor buttons to modify it.
   - **Layout:** Every panel has a **⠇** grip in its header. Drag it to move the panel within or between the three columns; a dashed placeholder shows the drop position. The arrangement is saved in your browser (localStorage) and restored on reload; **Reset layout** (top right) restores the default.
   - **File format library:** `src/io/files.ts` still parses/writes tube text files (`length area` per line, the original TubeN 2-line comma format, and an optional `#@synth {...}` settings comment). The Load/Save and Scale controls were removed from the UI.
3. **Acoustics:** Select `1–5` formants and switch between **Lossy (Fant 1972)** (default) and **Lossless (LF 1975)**.
4. **Voice Source & f₀ Contour panel:**
   - **Duration** 0.2–3.0 s (default 1.0 s).
   - **Voice tension (Rd)** 0.3 (pressed) – 2.7 (breathy), default 1.0; **Aspiration noise** level; **f₀ shift** ±12 semitones; **Jitter & shimmer** toggle (0.5 % / 3 %); sample rate 16 / 22.05 / 44.1 kHz.
   - **f₀ contour editor:** f₀ over time on a semitone-scaled axis (50–400 Hz). Drag points (endpoints move vertically only), click empty space to add a point, double-click or right-click a point to remove it. Interpolation is monotone cubic (PCHIP) in semitones.
   - **Presets:** Flat (100 Hz), Falling (statement), Rising (question), Rise–fall, Swedish accent 1 and Swedish accent 2 (two-peaked). The Swedish shapes are stylised approximations, not measured norms.
5. **Synthesis & Illustrate:**
   - **▶ Play** plays the synthesized vowel with the current settings directly in the browser.
   - **Generate Sound** plays and downloads a 16-bit PCM WAV named `hh-mm-ss.wav`.
   - **Illustrate** opens the plot (Tube Area Function, Peak Function, Transfer Function, f₀ Contour) with **Save PNG**.

## Acoustic Model Notes

- **Lossy Transmission-Line Model (default):** Cascades 2×2 ABCD chain matrices from lips to glottis ($c = 35{,}300\text{ cm/s}$, $\rho = 0.00114\text{ g/cm}^3$, $\mu = 1.86\times 10^{-4}\text{ dyn}\cdot\text{s/cm}^2$), including:
  - Viscous boundary-layer resistance $R_v$ and thermal boundary-layer conductance $G_t$.
  - Yielding vocal tract wall shunt admittance $Y_w = S / (R_w + j\omega M_w)$ with Fant (1972) wall mass $M_w = 1.5\text{ g/cm}^2$ and resistance $R_w = 1600\text{ dyn}\cdot\text{s/cm}^3$.
  - Lip radiation impedance $Z_{\text{rad}} = R_r \parallel j\omega L_r$ (circular piston in an infinite baffle).
  - Volume-velocity transfer function $H(f) = 1 / (C Z_{\text{rad}} + D)$, normalized peak function $Y(f) = 1 / (1 + |C Z_{\text{rad}} + D|^2)$, and 3-dB down formant bandwidths.
- **Lossless Mode (LF 1975):** Implements the Liljencrants & Fant (1975) determinant recursion (`l = [0, ...L]`, `a = [1, ...A]`) for direct comparison with the original Python `tuben.py`.
- **Synthesis:** Liljencrants–Fant (LF) glottal flow-derivative source parameterised by Rd (Fant 1995: Rap, Rkp, Rgp → Tp, Te, Ta; α solved for zero net flow, ε for return-phase continuity). Phase is accumulated sample by sample (4× oversampled, then low-pass decimated) so f₀ can vary continuously; each period draws its own jitter/shimmer. Aspiration is high-passed noise pulsed with the open phase. The source drives a cascade of 2-pole resonators at the predicted formant frequencies and bandwidths, plus higher-pole correction (neutral-tube resonances (2k−1)c/4L above the highest computed formant). The LF derivative already includes the +6 dB/oct lip-radiation characteristic. Output is DC-blocked, given 25 ms raised-cosine onset/offset and peak-normalised. `npx vite-node scripts/render-samples.ts` renders `samples/a-statement.wav` and `samples/i-question.wav` and prints an autocorrelation f₀-tracking check.

## Validation Against Paper Table 2 & Fant et al. (1969)

| Vowel | Fant et al. (1969) Target (F1 / F2 / F3) | Paper Table 2 TubeN Fit | 4-Tube Lossy (Fant 1972) | 4-Tube Lossless (LF 1975) | Fant 1970 Detailed Lossy |
| --- | --- | --- | --- | --- | --- |
| **[a]** | 600 / 925 / 2540 | 592 / 960 / 2817 | 525 / 824 / 2855 | 462 / 882 / 2880 | 713 / 1180 / 2612 |
| **[i]** | 255 / 2190 / 3150 | 256 / 2199 / 2986 | 243 / 2445 / 2762 | 171 / 2443 / 2861 | 291 / 2411 / 3005 |
| **[u]** | 290 / 595 / 2330 | 276 / 668 / 2629 | 269 / 1022 / 2701 | 195 / 993 / 2691 | 279 / 616 / 2394 |

### Differences from Original TubeN
- **Wall, viscous/thermal, and radiation losses:** Original `tuben.py` used lossless Liljencrants–Fant (1975) with zero radiation end correction (`l[0] = 0`). The default model here adds Fant (1972) wall vibration, viscous/thermal losses, and baffle radiation impedance, which naturally raises low-F1 closed-tract resonances (e.g. `[i]` F1 rises from `171 Hz` to `243 Hz`, `[u]` F1 from `195 Hz` to `269 Hz`) and provides realistic 3-dB bandwidths.
- **Table 1 vs Table 2 presets:** In the paper PDF, Table 1 prints five columns with the 3rd area repeated (`2.0 5.0 0.2 0.2 2.0`, `2.0 0.2 5.0 5.0 2.0`, `0.1 5.0 1.0 1.0 2.0`) alongside 4-tube lengths `[2, 6, 6, 2]` cm; these correspond to the 4-tube configurations in `tuben`'s README (`[2, 5, 0.2, 2]`, `[2, 0.2, 5, 2]`, `[0.1, 5, 1, 2]`). Table 2 reports the best fits from 50,000 randomized 4-tube configurations. Both the 4-tube presets and the multi-section Fant (1970) presets from the original GUI (`Tuben_new.py`) are included.
- **Synthesis source:** Uses an LF (Liljencrants–Fant) glottal flow-derivative source with an editable f₀ contour and adjustable duration (default 1.0 s, flat 100 Hz) rather than a raw impulse train (`f₀ = 70 Hz`, 1.5 s in the desktop Python GUI).
