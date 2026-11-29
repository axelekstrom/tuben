# TubeN Online

**Live app: https://axelekstrom.github.io/tuben/**

TubeN Online is a browser-based recreation of [TubeN](https://github.com/jbeskow/tuben), a vocal-tract tube model for formant prediction and vowel synthesis. You describe the vocal tract as a chain of cylindrical tube sections (lips → glottis). The app then:

- computes the acoustic transfer function, formants and bandwidths with five acoustic models (Fant 1972, Liljencrants & Fant 1975, Badin & Fant 1984, Kelly & Lochbaum 1962, Sondhi & Schroeter 1987), shown side by side in a **Compare Models** view with CSV export;
- synthesizes vowels with an LF glottal source (Rd voice quality, jitter/shimmer, aspiration), adjustable duration (0.2–3 s) and an editable f₀ contour, using either a formant cascade or a time-domain Kelly–Lochbaum waveguide;
- includes a **Mermelstein (1973)-style articulatory model** (jaw, tongue, lips, velum, hyoid; adjustable total vocal-tract length) that generates an N-tube area function for the tube editor;
- draws **Illustrate** figures (area function, peak function, transfer function, f₀) with PNG export;
- has draggable, rearrangeable panels whose layout is saved in your browser.

It is a static site with no backend. Everything runs in the browser.

![Compare models](screens/compare-models.png)

## Run locally

Requires Node.js 18+ (CI uses Node 20).

```bash
npm i            # install dependencies
npm run dev      # start the dev server (http://localhost:5173)
npm test         # run the Vitest unit tests (acoustics, models, synthesis, layout, file I/O)
npm run build    # type-check and build the static site into ./site/
npm run preview  # serve the built site locally
```

The build uses relative asset paths (`base: './'`), so `site/` can be hosted at `/` or under a subpath. The GitHub Pages deployment (`.github/workflows/pages.yml`) runs the tests, builds the site and publishes `site/` on every push to `main`.

## How to Use

1. **Orientation:** Sections are ordered from **lips (`x = 0 cm`) → glottis (`x = L_total`)**, matching the original TubeN convention (`tuben.py`, `Fant1971.csv`, and Figures 1 & 3 of the paper).
2. **Tube Editor:**
   - **Examples:** One-click presets for **4-Tube (Table 1, `2–6–6–2 cm`)** `[a]`, `[i]`, `[u]` and **Fant (1970) Paper Models** `[a]`, `[i]`, `[u]`.
   - **Add / Remove / Alter / Obliviate:** Click any section in the schematic or section table to select it; use arrow keys (`←/→` length `±0.1 cm`, `↑/↓` area `±0.1 cm²`) or the editor buttons to modify it.
   - **Layout:** Every panel has a **⠇** grip in its header. Drag it to move the panel within or between the three columns; a dashed placeholder shows the drop position. The arrangement is saved in your browser (localStorage) and restored on reload; **Reset layout** (top right) restores the default.
   - **File format library:** `src/io/files.ts` still parses/writes tube text files (`length area` per line, the original TubeN 2-line comma format, and an optional `#@synth {...}` settings comment). The Load/Save and Scale controls were removed from the UI.
3. **Acoustics:** Select `1–5` formants and pick a **Model**: Lossy (Fant 1972, default), Lossless (Liljencrants–Fant 1975), Badin & Fant (1984), Kelly–Lochbaum (1962) or Sondhi–Schroeter (1987). The chosen model drives the formant table, transfer and peak plots, Illustrate, and the formant-cascade synthesis. URL shortcut: `?model=badin-fant-1984` etc.
   - **Compare Models** panel: overlays all five transfer functions (distinct colours, legend, each normalised to 0 dB at the lowest frequency) and lists F1–F5 / bandwidths per model side by side. **Copy CSV** / **Export CSV** give one row per model. The Compare checkbox turns the (debounced) computation off; the panel redraws on resize and after layout drags.
   - **Articulatory (Mermelstein)** panel: sliders for jaw angle, tongue body x/y, tongue tip x/y, lip protrusion and opening, velum lowering, hyoid x/y; presets neutral/[i]/[a]/[u]; midsagittal outline showing the *N* resampled tubes as equal-length cross-sections along the centreline (shaded by area, red = narrow → blue = wide) over the faint Mermelstein analysis grid, plus a stepped area-function strip of the N tubes (glottis → lips); the drawing updates on every slider move and Tubes change (typing, spinner, arrow keys); **Send to tube editor** resamples the area function into *N* equal tubes (default 20, 4–60); **Live link** updates the tube editor while sliders move and when the Tubes count changes.
   - **Total length** (10–22 cm, slider + number input; default = the posture's natural length, shown next to the label): **Natural** reset and quick presets Child 12 / Female 14.5 / Male 17.5. Scaling is uniform along the tract by s = target/natural: section lengths × s; with **Scale cross-sections too** (default) areas × s² (whole-anatomy scaling), unticked = length only (areas unchanged). The drawing is scaled about the glottis (a shorter tract is drawn smaller; label `L = … cm (×s)` and a 2 cm scale bar), and the N-tube resampling, area strip, Live link and Send to tube editor all use the scaled tract. The length setting is remembered in localStorage. Example (neutral preset, natural 16.08 cm → 498/1490/2502 Hz): 14 cm → 567/1709/2873 (whole) or 557/1697/2869 (length only); 2/3 length → ×1.47/1.50/1.50 (whole) or ×1.39/1.46/1.49 (length only).
   - **Synthesis path** (Voice Source panel): *Formant cascade* (default) or *Kelly–Lochbaum waveguide*, which runs the current tube directly in the time domain.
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

## Additional Acoustic Models (TubeN Online)

All frequency-domain models share one chain-matrix engine (`src/acoustics/chain.ts`): sections from lips→glottis, each `[cosh γl, Z_c sinh γl; sinh γl / Z_c, cosh γl]` with `γ = √(Z′Y′)`, `Z_c = √(Z′/Y′)`, `U_L/U_g = 1/(M₁₀ Z_L + M₁₁)` (closed glottis).

### Badin & Fant (1984), `src/acoustics/badinFant.ts`
P. Badin & G. Fant, "Notes on vocal tract computation", STL-QPSR 25(2-3):53–108.
- Viscous series resistance `R = (S/A²)·√(ωρμ/2)` (Eq. 31a) and heat-conduction shunt conductance `G = S(η−1)/(ρc²)·√(λω/(2c_pρ))` (Eq. 31b); S = perimeter (circular), ρ = 1.14e-3, μ = 1.86e-4, λ = 0.055e-3, c_p = 0.24, η = 1.4, c = 35 300 cm/s (the paper's NT tube, 16.5444 cm, gives odd multiples of 500 Hz).
- Wall impedance per unit length as in Fig. 11/Eq. 34: shunt `1/(jωL_w + R_w)` scaled with perimeter, tuned so that the closed-tube wall resonance is F_w = 190 Hz with B_w0 = 76 Hz (§2.3.3). Wall stiffness is neglected (as in the paper).
- Radiation: the SKF network of Fig. 8, `(L₁ ∥ C ∥ R) + L₂` with `L₁ = 4.23e-4/√A₀`, `R = 45.9/A₀`, `C = 1.033e-7·A₀^1.5`, `L₂ = 7.11e-5/√A₀` (paper: within 0.5 % of the piston-in-sphere model).
- Formants and bandwidths from the complex poles, found by linearising the determinant around each peak (§1.3.1), not 3-dB widths.
- **Approximations:** Fig. 8 prints L₁ ∝ √A₀; we use 1/√A₀ because that is dimensionally consistent and matches Fig. 9 (normalised reactance ≈ 0.22 at 2 kHz for A = 2 cm²), so we treat it as a misprint. Walls are distributed along the tract rather than the paper's lumped area-dependent element, so Table VII(B)-style results differ slightly.

Validation, NT tube (16.5444 cm × 6 cm²), paper values in brackets:

| Condition | F1–F5 (Hz) | B1–B5 (Hz) |
| --- | --- | --- |
| SKF radiation + R&G, rigid walls (Table VII A) | 501.4 / 1507.1 / 2520.0 / 3540.8 / 4568.4 [502.2 / 1507.8 / 2521.7 / 3545.6 / 4580.4] | |
| Radiation reactance only (Table IVa A) | 501.4 / 1507.7 / 2523.6 / 3552.5 / 4596.5 [507.2 / 1523.3 / 2550.6 / 3593.7 / 4652.5] | |
| + walls, reactance only (Table IVa D) | 536.2 / 1519.7 / 2530.7 / 3557.7 / 4600.5 [539.7 / 1534.5 / 2557.4 / 3598.5 / 4656.4] | |
| R&G only (Table VIII 1) | | 4.9 / 8.6 / 11.2 / 13.6 / 15.7 [4.8 / 8.7 / 11.4 / 13.8 / 15.9] |
| Radiation only (Table VIII 2) | | 3.7 / 31.1 / 78.5 / 136.7 / 199.3 [2.8 / 29.5 / 80.1 / 142.1 / 205.3] |
| Walls only (Table VIII 3) | | 9.4 / 1.2 / 0.4 / 0.2 / 0.1 [10.6 / 1.0 / 0.2 / 0.1 / 0.1] |
| Full model (default; Table VIII 5) | 535.6 / 1519.0 / 2527.2 / 3546.0 / 4572.3 | 17.7 / 40.8 / 89.9 / 149.8 / 213.5 [18.3 / 39.2 / 91.6 / 155.3 / 219.7] |

Known discrepancy: with no radiation at all (Table III), our R&G bandwidths are 5.5 / 9.5 / 12.3 / 14.5 / 16.5 Hz against 4.8 / 8.3 / 10.7 / 12.6 / 14.3. Our "reactance only" frequencies are about 1.2 % lower than Table IVa(A).

### Kelly & Lochbaum (1962), `src/acoustics/kellyLochbaum.ts`
- The tube is resampled into N equal sections of length `l = c/fs` (one-sample delay per direction), with N = round(L·fs_nom/c) and fs_eff = N·c/L, so the tract length is exact (fs_nom = 88.2 kHz by default).
- Junction reflection (pressure waves) `r_k = (A_k − A_{k+1})/(A_k + A_{k+1})`; glottal reflection r_g = 0.98; lip termination = baffled-piston L∥R load turned into a first-order reflection filter by the bilinear transform; propagation loss 0.9995 per section per direction (stands in for all distributed losses).
- Transfer function = FFT (radix-2, `src/acoustics/fft.ts`) of a 0.75 s impulse response, interpolated onto the 1 Hz grid; formants by peak picking with 3-dB bandwidths.
- Convergence on Fant [a] (open lip end, r_g = 1, loss 0.9999): fs 22 050 → 738/1328/2745/4096/5012; 88 200 → 722/1289/2708/4000/4391; 352 800 → 719/1283/2693/3983/4361 = LF 1975 (718/1283/2693/3983/4361).
- Optional time-domain path: `synthesizeKL` drives the same waveguide with the LF flow derivative at fs_eff and resamples (windowed sinc) to the output rate.

### Sondhi & Schroeter (1987), `src/acoustics/sondhiSchroeter.ts`
M. M. Sondhi & J. Schroeter, "A hybrid time-frequency domain articulatory speech synthesizer", IEEE Trans. ASSP 35(7):955–967 (IEEE, not JASA).
- Per-unit-length line `Z′ = (ρ/A)(jω + α)`, `Y′ = (A/ρc²)(jω + β)`, with `α = √(jωc₁)` and `β = jω·ω₀²/((jω + a)jω + b) + α`; a = 130π, b = (30π)², c₁ = 4, ω₀² = (406π)², c = 35 000 cm/s, ρ = 1.14e-3.
- Radiation: a pulsating sphere of radius r = √(A/π): `Z = ρc/(4πr²)·(r²ω² + jcrω)/(c² + r²ω²)`.
- Formants by peak picking with 3-dB bandwidths.
- **Caveat:** the primary paper was not accessible while implementing this; equations and constants come from secondary sources (Kaburagi 2019 Interspeech, and a 2014 Japanese derivation that reproduces the paper's Eqs.) and Sondhi & Schroeter's CRC handbook chapter. The radiation load is the common pulsating-sphere simplification. The paper's time-domain glottis/hybrid part is not implemented.

### Mermelstein (1973) articulatory model, `src/articulatory/mermelstein.ts`
P. Mermelstein, "Articulatory model for the study of speech production", JASA 53(4):1070–1082.
- Midsagittal geometry in cm. The jaw rotates about a condyle pivot (with a small forward glide of 0.035 cm/°, an approximation); the tongue body is a circle (R = 2 cm) carried by the jaw and offset by tongue x/y; the tongue tip, lips (protrusion, opening), velum and hyoid are moved directly.
- Sagittal distances are measured on Mermelstein's three-region grid: horizontal lines in the pharynx (0.5 cm), radial lines in the oral cavity (7.5°), vertical lines at the lips (0.4 cm). They are converted with `A = α·d^β` (pharynx 1.6/1.5, oral 1.8/1.5, lips 2.0/1.5; Heinz & Stevens-style coefficients), with a minimum area of 0.05 cm². The result is then resampled into N equal tubes.
- **Approximations:** The contours are a hand-built simplification of Mermelstein's figure, not his digitised outlines. The velum reshapes the outline only (there is no nasal branch). The α/β coefficients are generic, not speaker-fitted. The presets come from a constrained random search toward textbook formants (lossy model, 20 tubes): neutral 498/1490/2502, [i] 266/2266/3005, [a] 709/1118/2626, [u] 318/874/2312 (with protruded, narrowed lips).

### Cross-model check: uniform tube 17.5 cm × 5 cm² (ideal 504/1513/2521)

| Model | F1–F5 (Hz) |
| --- | --- |
| Fant 1972 (lossy) | 511 / 1443 / 2400 / 3370 / 4348 |
| LF 1975 (lossless) | 504 / 1513 / 2521 / 3530 / 4539 |
| Badin & Fant 1984 | 513.7 / 1448.1 / 2405.8 / 3372.1 / 4344.6 |
| Kelly–Lochbaum 1962 | 475 / 1430 / 2392 / 3364 / 4343 |
| Sondhi–Schroeter 1987 | 519 / 1468 / 2446 / 3433 / 4426 |

Lossy models put F2+ below c(2k−1)/4L because of the radiation end correction, and F1 above it because of the walls. KL is lowest because of its frequency-dependent piston reflection filter and the absence of a wall shunt.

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

## Credits

- **Original TubeN:** Jonas Beskow (KTH Royal Institute of Technology), [github.com/jbeskow/tuben](https://github.com/jbeskow/tuben) (MIT License): `tuben.py` (Liljencrants & Fant 1975 tube-to-formant computation) and the TubeN GUI / 3D-printing tools. The presets and the file format here follow that project.
- **TubeN paper:** Zhang, K., Song, R., Tu, R., Edlund, J., Beskow, J., & Ekström, A. G. (2024). Modeling, synthesis and 3D printing of tube vocal tract models with a codeless graphical user interface. In *Proceedings from FONETIK 2024*, Stockholm, June 3–5, 2024 (pp. 155–160). Stockholm University. [Zenodo record 11396112](https://zenodo.org/records/11396112)
- TubeN Online is a recreation for teaching and research and is not affiliated with the original authors' releases.

## References

- Badin, P., & Fant, G. (1984). Notes on vocal tract computation. *STL-QPSR*, 25(2–3), 53–108. KTH, Stockholm.
- Fant, G. (1970). *Acoustic Theory of Speech Production* (2nd ed.). Mouton.
- Fant, G. (1972). Vocal tract wall effects, losses, and resonance bandwidths. *STL-QPSR*, 13(2–3), 28–52.
- Fant, G. (1995). The LF-model revisited. Transformations and frequency domain analysis. *STL-QPSR*, 36(2–3), 119–156.
- Fant, G., Liljencrants, J., & Lin, Q. (1985). A four-parameter model of glottal flow. *STL-QPSR*, 26(4), 1–13.
- Kelly, J. L., & Lochbaum, C. C. (1962). Speech synthesis. In *Proceedings of the Fourth International Congress on Acoustics*, Copenhagen, Paper G42.
- Liljencrants, J., & Fant, G. (1975). Computer program for VT-resonance frequency calculations. *STL-QPSR*, 16(4), 15–20.
- Mermelstein, P. (1973). Articulatory model for the study of speech production. *Journal of the Acoustical Society of America*, 53(4), 1070–1082.
- Sondhi, M. M., & Schroeter, J. (1987). A hybrid time-frequency domain articulatory speech synthesizer. *IEEE Transactions on Acoustics, Speech, and Signal Processing*, 35(7), 955–967.

## License

MIT; see [LICENSE](LICENSE).
