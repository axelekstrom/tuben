import './style.css';
import {
  computeAcoustics,
  type AcousticModelType,
  type AcousticsOutput,
  type TubeSection
} from './acoustics/model';
import { FANT_1970_PRESETS, FOUR_TUBE_PRESETS, type TubePreset } from './acoustics/presets';
import {
  DEFAULT_SYNTH_SETTINGS,
  encodeWav,
  formatTimestampFilename,
  synthesizeWithSettings,
  type SynthSettings
} from './acoustics/synth';
import { getContourPreset, makeContourFn } from './acoustics/contour';
import { formatTubeFile, parseTubeFile, sanitizeSynthSettings } from './io/files';
import { ContourEditor } from './ui/contourEditor';
import { renderIllustrationCanvas, renderTransferPlot } from './ui/plots';
import { renderTubeSchematic } from './ui/schematic';

interface AppState {
  sections: TubeSection[];
  selectedIndex: number | null;
  numFormants: number;
  model: AcousticModelType;
  acoustics: AcousticsOutput | null;
  activePresetId: string | null;
  synth: SynthSettings;
}

const state: AppState = {
  sections: [],
  selectedIndex: null,
  numFormants: 4,
  model: 'lossy',
  acoustics: null,
  activePresetId: null,
  synth: { ...DEFAULT_SYNTH_SETTINGS, contour: DEFAULT_SYNTH_SETTINGS.contour.map((p) => ({ ...p })) }
};

// DOM elements
const numFormantsEl = document.getElementById('num-formants') as HTMLSelectElement;
const acousticModelEl = document.getElementById('acoustic-model') as HTMLSelectElement;
const schematicContainer = document.getElementById('schematic-container') as HTMLDivElement;
const transferCanvas = document.getElementById('transfer-canvas') as HTMLCanvasElement;
const statusBox = document.getElementById('status-box') as HTMLDivElement;
const formantTableBody = document.querySelector('#formant-table tbody') as HTMLTableSectionElement;
const sectionTableBody = document.querySelector('#section-table tbody') as HTMLTableSectionElement;
const secCountEl = document.getElementById('sec-count') as HTMLSpanElement;
const totalLenEl = document.getElementById('total-len') as HTMLSpanElement;
const scaleInput = document.getElementById('scale-factor') as HTMLInputElement;
const fileInput = document.getElementById('file-input') as HTMLInputElement;

const sectionModal = document.getElementById('section-modal') as HTMLDivElement;
const sectionModalTitle = document.getElementById('section-modal-title') as HTMLHeadingElement;
const sectionModalHint = document.getElementById('section-modal-hint') as HTMLParagraphElement;
const sectionForm = document.getElementById('section-form') as HTMLFormElement;
const inputLengths = document.getElementById('input-lengths') as HTMLInputElement;
const inputAreas = document.getElementById('input-areas') as HTMLInputElement;
const sectionFormError = document.getElementById('section-form-error') as HTMLParagraphElement;

const illustrateModal = document.getElementById('illustrate-modal') as HTMLDivElement;
const illustrateCanvas = document.getElementById('illustrate-canvas') as HTMLCanvasElement;
const chkTube = document.getElementById('chk-tube') as HTMLInputElement;
const chkPeak = document.getElementById('chk-peak') as HTMLInputElement;
const chkTransfer = document.getElementById('chk-transfer') as HTMLInputElement;
const chkF0 = document.getElementById('chk-f0') as HTMLInputElement;

const inDuration = document.getElementById('in-duration') as HTMLInputElement;
const inRd = document.getElementById('in-rd') as HTMLInputElement;
const inAsp = document.getElementById('in-asp') as HTMLInputElement;
const inShift = document.getElementById('in-shift') as HTMLInputElement;
const chkJitter = document.getElementById('chk-jitter') as HTMLInputElement;
const selRate = document.getElementById('sel-rate') as HTMLSelectElement;
const selContour = document.getElementById('sel-contour') as HTMLSelectElement;
const contourCanvas = document.getElementById('contour-canvas') as HTMLCanvasElement;
const contourReadout = document.getElementById('contour-readout') as HTMLSpanElement;

let modalMode: 'add' | 'alter' = 'add';
let audioCtx: AudioContext | null = null;
let activeSource: AudioBufferSourceNode | null = null;

function setStatus(msg: string): void {
  statusBox.textContent = msg;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function recomputeAndRender(customStatus?: string): void {
  if (state.sections.length === 0) {
    state.acoustics = null;
    state.selectedIndex = null;
  } else {
    if (state.selectedIndex !== null && state.selectedIndex >= state.sections.length) {
      state.selectedIndex = state.sections.length - 1;
    }
    state.acoustics = computeAcoustics(state.sections, {
      numFormants: state.numFormants,
      model: state.model
    });
  }

  // Preset button highlights
  document.querySelectorAll<HTMLButtonElement>('.btn-preset').forEach((btn) => {
    const id = `${btn.dataset.group === 'four-tube' ? '4tube' : 'fant'}-${btn.dataset.vowel}`;
    btn.classList.toggle('active', id === state.activePresetId);
  });

  // Schematic
  renderTubeSchematic(schematicContainer, state.sections, state.selectedIndex, {
    onSelect: (idx) => {
      state.selectedIndex = idx;
      const s = state.sections[idx];
      recomputeAndRender(
        `Section ${idx + 1} selected: length = ${s.length} cm, area = ${s.area} cm²`
      );
      schematicContainer.focus();
    }
  });

  // Formants table
  formantTableBody.innerHTML = '';
  if (state.acoustics && state.acoustics.formants.length > 0) {
    for (const fmt of state.acoustics.formants) {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><strong>F${fmt.index}</strong></td>
        <td>${fmt.frequency}</td>
        <td>${state.model === 'lossy' ? fmt.bandwidth : '—'}</td>
        <td>${fmt.magnitudeDb.toFixed(1)}</td>
      `;
      formantTableBody.appendChild(tr);
    }
  } else {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td colspan="4" style="text-align:center;color:#64748b;">No formants computed</td>';
    formantTableBody.appendChild(tr);
  }

  // Sections table
  secCountEl.textContent = String(state.sections.length);
  const totalLen = state.sections.reduce((acc, s) => acc + s.length, 0);
  totalLenEl.textContent = totalLen.toFixed(1);
  sectionTableBody.innerHTML = '';
  state.sections.forEach((sec, idx) => {
    const tr = document.createElement('tr');
    if (idx === state.selectedIndex) tr.className = 'selected-row';
    tr.innerHTML = `
      <td>${idx + 1}</td>
      <td>${sec.length}</td>
      <td>${sec.area}</td>
    `;
    tr.addEventListener('click', () => {
      state.selectedIndex = idx;
      recomputeAndRender(
        `Section ${idx + 1} selected: length = ${sec.length} cm, area = ${sec.area} cm²`
      );
    });
    sectionTableBody.appendChild(tr);
  });

  // Transfer plot
  const plotW = Math.max(360, transferCanvas.clientWidth || 860);
  renderTransferPlot(transferCanvas, state.acoustics, plotW, 260);

  if (customStatus) {
    setStatus(customStatus);
  } else if (state.acoustics) {
    const fStr = state.acoustics.formants.map((f) => `F${f.index}=${f.frequency}`).join(', ');
    setStatus(
      `${state.sections.length} section(s), total ${totalLen.toFixed(1)} cm\nFormants (Hz): ${fStr || 'none'}`
    );
  }
}

function loadPreset(preset: TubePreset): void {
  state.sections = preset.sections.map((s) => ({ ...s }));
  state.selectedIndex = null;
  state.activePresetId = preset.id;
  recomputeAndRender(`Loaded ${preset.description}`);
}

function openSectionModal(mode: 'add' | 'alter'): void {
  modalMode = mode;
  sectionFormError.hidden = true;
  sectionFormError.textContent = '';

  if (mode === 'add') {
    sectionModalTitle.textContent = 'Add Tube Section(s)';
    sectionModalHint.textContent =
      'Enter one value or comma-separated values (inserted after selected section, or at glottis end).';
    inputLengths.value = '';
    inputAreas.value = '';
  } else {
    if (state.selectedIndex === null || !state.sections[state.selectedIndex]) {
      setStatus('Select a tube section in the schematic or table before clicking Alter.');
      return;
    }
    const sec = state.sections[state.selectedIndex];
    sectionModalTitle.textContent = `Alter Section #${state.selectedIndex + 1}`;
    sectionModalHint.textContent = 'Enter a single new length (cm) and area (cm²) for this section.';
    inputLengths.value = String(sec.length);
    inputAreas.value = String(sec.area);
  }

  sectionModal.hidden = false;
  inputLengths.focus();
}

function closeModal(id: string): void {
  const el = document.getElementById(id);
  if (el) el.hidden = true;
}

sectionForm.addEventListener('submit', (ev) => {
  ev.preventDefault();
  sectionFormError.hidden = true;

  const rawL = inputLengths.value.split(',').map((s) => s.trim()).filter(Boolean);
  const rawA = inputAreas.value.split(',').map((s) => s.trim()).filter(Boolean);

  if (rawL.length === 0 || rawA.length === 0) {
    sectionFormError.textContent = 'Please provide both length and area values.';
    sectionFormError.hidden = false;
    return;
  }

  const L = rawL.map(Number);
  const A = rawA.map(Number);
  if (L.some((v) => !Number.isFinite(v) || v <= 0) || A.some((v) => !Number.isFinite(v) || v <= 0)) {
    sectionFormError.textContent = 'All lengths and areas must be positive numbers (> 0).';
    sectionFormError.hidden = false;
    return;
  }

  if (modalMode === 'alter') {
    if (L.length !== 1 || A.length !== 1 || state.selectedIndex === null) {
      sectionFormError.textContent = 'Alter expects a single length and a single area.';
      sectionFormError.hidden = false;
      return;
    }
    state.sections[state.selectedIndex] = { length: L[0], area: A[0] };
    state.activePresetId = null;
    closeModal('section-modal');
    recomputeAndRender(`Altered section ${state.selectedIndex + 1} → L=${L[0]} cm, A=${A[0]} cm².`);
    return;
  }

  if (L.length !== A.length) {
    sectionFormError.textContent = `Length count (${L.length}) must match area count (${A.length}).`;
    sectionFormError.hidden = false;
    return;
  }

  const added: TubeSection[] = L.map((length, i) => ({ length, area: A[i] }));
  const insertAt = state.selectedIndex !== null ? state.selectedIndex + 1 : state.sections.length;
  state.sections.splice(insertAt, 0, ...added);
  state.activePresetId = null;
  closeModal('section-modal');
  recomputeAndRender(`Added ${added.length} section(s).`);
});

function playCurrentVowel(): { samples: Float32Array; sampleRate: number } | null {
  if (!state.acoustics || state.acoustics.formants.length === 0) {
    setStatus('No formants available to synthesize. Add or load a tube first.');
    return null;
  }

  const totalLen = state.sections.reduce((acc, s) => acc + s.length, 0);
  const { samples, sampleRate } = synthesizeWithSettings(state.acoustics.formants, state.synth, totalLen);

  try {
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtor) {
      if (!audioCtx) audioCtx = new AudioCtor();
      if (audioCtx.state === 'suspended') {
        void audioCtx.resume();
      }
      if (activeSource) {
        try {
          activeSource.stop();
        } catch {
          // ignore
        }
      }
      const buffer = audioCtx.createBuffer(1, samples.length, sampleRate);
      buffer.getChannelData(0).set(samples);
      const src = audioCtx.createBufferSource();
      src.buffer = buffer;
      src.connect(audioCtx.destination);
      src.start();
      activeSource = src;
    }
  } catch {
    // Headless or audio-restricted browser; WAV synthesis still succeeds
  }

  return { samples, sampleRate };
}

function refreshIllustrateCanvas(): void {
  if (!state.acoustics || state.sections.length === 0) return;
  renderIllustrationCanvas(illustrateCanvas, state.sections, state.acoustics, {
    tube: chkTube.checked,
    peak: chkPeak.checked,
    transfer: chkTransfer.checked,
    f0: chkF0.checked
  }, 840, { points: state.synth.contour, shiftSt: state.synth.shiftSt, durationSec: state.synth.durationSec });
}

// Button wiring
document.getElementById('btn-add')?.addEventListener('click', () => openSectionModal('add'));
document.getElementById('btn-alter')?.addEventListener('click', () => openSectionModal('alter'));

document.getElementById('btn-remove')?.addEventListener('click', () => {
  if (state.sections.length === 0) {
    setStatus('Tube is empty.');
    return;
  }
  if (state.selectedIndex === null) {
    setStatus('Select a tube section first to remove it.');
    return;
  }
  const removedIdx = state.selectedIndex;
  state.sections.splice(removedIdx, 1);
  state.selectedIndex = null;
  state.activePresetId = null;
  recomputeAndRender(`Removed section ${removedIdx + 1}.`);
});

document.getElementById('btn-obliviate')?.addEventListener('click', () => {
  state.sections = [];
  state.selectedIndex = null;
  state.activePresetId = null;
  recomputeAndRender('Obliviate! All tube sections have been cleared.');
});

document.getElementById('btn-scale')?.addEventListener('click', () => {
  if (state.sections.length === 0) {
    setStatus('Load or add a tube before scaling.');
    return;
  }
  const factor = Number(scaleInput.value);
  if (!Number.isFinite(factor) || factor <= 0) {
    setStatus('Scale factor must be a positive number.');
    return;
  }
  state.sections = state.sections.map((s) => ({
    length: Math.max(0.05, Number((s.length * factor).toFixed(3))),
    area: Math.max(0.02, Number((s.area * factor).toFixed(3)))
  }));
  state.activePresetId = null;
  recomputeAndRender(`Scaled all tube sections linearly by ${factor}×.`);
});

document.getElementById('btn-load')?.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = parseTubeFile(text);
    state.sections = parsed.sections;
    state.selectedIndex = null;
    state.activePresetId = null;
    if (parsed.synth) applySynthSettings(parsed.synth);
    recomputeAndRender(
      `Loaded ${state.sections.length} section(s) from "${file.name}"` +
        (parsed.synth ? ' with synthesis settings.' : ' (no synthesis settings; kept current).')
    );
  } catch (err) {
    setStatus(`Load error: ${(err as Error).message}`);
  } finally {
    fileInput.value = '';
  }
});

document.getElementById('btn-save')?.addEventListener('click', () => {
  if (state.sections.length === 0) {
    setStatus('Nothing to save — tube is empty.');
    return;
  }
  const txt = formatTubeFile(state.sections, state.synth);
  downloadBlob(new Blob([txt], { type: 'text/plain;charset=utf-8' }), 'tuben-sequence.txt');
  setStatus(`Saved ${state.sections.length} section(s) to tuben-sequence.txt.`);
});

document.querySelectorAll<HTMLButtonElement>('.btn-preset').forEach((btn) => {
  btn.addEventListener('click', () => {
    const group = btn.dataset.group;
    const vowel = btn.dataset.vowel as 'a' | 'i' | 'u';
    const preset = group === 'four-tube' ? FOUR_TUBE_PRESETS[vowel] : FANT_1970_PRESETS[vowel];
    loadPreset(preset);
  });
});

numFormantsEl.addEventListener('change', () => {
  state.numFormants = Number(numFormantsEl.value);
  recomputeAndRender();
});

acousticModelEl.addEventListener('change', () => {
  state.model = acousticModelEl.value as AcousticModelType;
  recomputeAndRender();
});

document.getElementById('btn-play')?.addEventListener('click', () => {
  const res = playCurrentVowel();
  if (res && state.acoustics) {
    const fStr = state.acoustics.formants.map((f) => `${f.frequency} Hz`).join(', ');
    setStatus(`Playing ${describeSynth()}\nFormants: ${fStr}`);
  }
});

document.getElementById('btn-generate')?.addEventListener('click', () => {
  const res = playCurrentVowel();
  if (!res) return;
  const wavBytes = encodeWav(res.samples, res.sampleRate);
  const filename = formatTimestampFilename(new Date(), 'wav');
  downloadBlob(new Blob([wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' }), filename);
  setStatus(`Generated & downloaded ${filename} (${describeSynth()}, 16-bit PCM WAV).`);
});

document.getElementById('btn-illustrate')?.addEventListener('click', () => {
  if (!state.acoustics || state.sections.length === 0) {
    setStatus('Load or add a tube before opening Illustrate.');
    return;
  }
  illustrateModal.hidden = false;
  refreshIllustrateCanvas();
});

[chkTube, chkPeak, chkTransfer, chkF0].forEach((chk) => {
  chk.addEventListener('change', refreshIllustrateCanvas);
});

document.getElementById('btn-save-png')?.addEventListener('click', () => {
  const filename = formatTimestampFilename(new Date(), 'png');
  illustrateCanvas.toBlob((blob) => {
    if (blob) {
      downloadBlob(blob, `tuben-${filename}`);
      setStatus(`Saved illustration PNG: tuben-${filename}`);
    }
  }, 'image/png');
});

document.querySelectorAll<HTMLElement>('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => closeModal(btn.dataset.close!));
});

[sectionModal, illustrateModal].forEach((backdrop) => {
  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) backdrop.hidden = true;
  });
});

window.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') {
    sectionModal.hidden = true;
    illustrateModal.hidden = true;
    return;
  }
  if (document.activeElement !== schematicContainer || state.selectedIndex === null) return;
  const idx = state.selectedIndex;
  const sec = state.sections[idx];
  if (!sec) return;

  if (ev.key === 'ArrowUp') {
    ev.preventDefault();
    sec.area = Math.max(0.1, Number((sec.area + 0.1).toFixed(2)));
    state.activePresetId = null;
    recomputeAndRender();
  } else if (ev.key === 'ArrowDown') {
    ev.preventDefault();
    sec.area = Math.max(0.1, Number((sec.area - 0.1).toFixed(2)));
    state.activePresetId = null;
    recomputeAndRender();
  } else if (ev.key === 'ArrowRight') {
    ev.preventDefault();
    sec.length = Math.max(0.1, Number((sec.length + 0.1).toFixed(2)));
    state.activePresetId = null;
    recomputeAndRender();
  } else if (ev.key === 'ArrowLeft') {
    ev.preventDefault();
    sec.length = Math.max(0.1, Number((sec.length - 0.1).toFixed(2)));
    state.activePresetId = null;
    recomputeAndRender();
  } else if (ev.key === 'Tab') {
    ev.preventDefault();
    state.selectedIndex = (idx + 1) % state.sections.length;
    recomputeAndRender();
  }
});

// Resize listener for crisp transfer plot
const resizeObserver = new ResizeObserver(() => {
  if (state.acoustics) {
    const w = Math.max(360, transferCanvas.clientWidth || 860);
    renderTransferPlot(transferCanvas, state.acoustics, w, 260);
  }
});
resizeObserver.observe(transferCanvas);

// ---- Voice source & f0 contour ----
function describeSynth(): string {
  const s = state.synth;
  const fn = makeContourFn(s.contour, s.shiftSt);
  const a = Math.round(fn(0));
  const b = Math.round(fn(1));
  return `${s.durationSec.toFixed(2)} s, f0 ${a}→${b} Hz, Rd ${s.rd.toFixed(2)}, ${(s.sampleRate / 1000).toFixed(s.sampleRate % 1000 ? 2 : 0)} kHz`;
}

function updateSynthOutputs(): void {
  const s = state.synth;
  (document.getElementById('out-duration') as HTMLOutputElement).textContent = `${s.durationSec.toFixed(2)} s`;
  (document.getElementById('out-rd') as HTMLOutputElement).textContent = s.rd.toFixed(2);
  (document.getElementById('out-asp') as HTMLOutputElement).textContent = `${Math.round(s.aspiration * 100)} %`;
  (document.getElementById('out-shift') as HTMLOutputElement).textContent = `${s.shiftSt > 0 ? '+' : ''}${s.shiftSt} st`;
  const fn = makeContourFn(s.contour, s.shiftSt);
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i <= 100; i++) {
    const v = fn(i / 100);
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  contourReadout.textContent = `${s.contour.length} pts · ${Math.round(lo)}–${Math.round(hi)} Hz`;
}

function applySynthSettings(s: SynthSettings): void {
  state.synth = sanitizeSynthSettings({
    duration: s.durationSec,
    f0: s.contour.map((p) => [p.t, p.hz]),
    shiftSt: s.shiftSt,
    rd: s.rd,
    aspiration: s.aspiration,
    jitter: s.jitter,
    shimmer: s.shimmer,
    sampleRate: s.sampleRate
  });
  inDuration.value = String(state.synth.durationSec);
  inRd.value = String(state.synth.rd);
  inAsp.value = String(state.synth.aspiration);
  inShift.value = String(state.synth.shiftSt);
  chkJitter.checked = state.synth.jitter > 0 || state.synth.shimmer > 0;
  selRate.value = String(state.synth.sampleRate);
  contourEditor.setPoints(state.synth.contour);
  updateSynthOutputs();
}

const contourEditor = new ContourEditor(
  contourCanvas,
  state.synth.contour,
  () => ({ shiftSt: state.synth.shiftSt, durationSec: state.synth.durationSec }),
  (pts) => {
    state.synth.contour = pts;
    selContour.value = '';
    updateSynthOutputs();
  }
);

inDuration.addEventListener('input', () => {
  state.synth.durationSec = Number(inDuration.value);
  updateSynthOutputs();
  contourEditor.render();
});
inRd.addEventListener('input', () => {
  state.synth.rd = Number(inRd.value);
  updateSynthOutputs();
});
inAsp.addEventListener('input', () => {
  state.synth.aspiration = Number(inAsp.value);
  updateSynthOutputs();
});
inShift.addEventListener('input', () => {
  state.synth.shiftSt = Number(inShift.value);
  updateSynthOutputs();
  contourEditor.render();
});
chkJitter.addEventListener('change', () => {
  state.synth.jitter = chkJitter.checked ? DEFAULT_SYNTH_SETTINGS.jitter : 0;
  state.synth.shimmer = chkJitter.checked ? DEFAULT_SYNTH_SETTINGS.shimmer : 0;
});
selRate.addEventListener('change', () => {
  state.synth.sampleRate = Number(selRate.value);
  updateSynthOutputs();
});
selContour.addEventListener('change', () => {
  if (!selContour.value) return;
  const id = selContour.value;
  state.synth.contour = getContourPreset(id);
  contourEditor.setPoints(state.synth.contour);
  updateSynthOutputs();
  selContour.value = id;
  setStatus(`f0 contour preset: ${selContour.selectedOptions[0]?.textContent ?? id}`);
});

const contourResize = new ResizeObserver(() => {
  contourEditor.resize(Math.max(280, contourCanvas.clientWidth || 600), 190);
});
contourResize.observe(contourCanvas);
updateSynthOutputs();

// Boot with [i] example (or URL query param ?preset=...)
const params = new URLSearchParams(window.location.search);
const presetParam = params.get('preset');
if (presetParam === '4tube-a') loadPreset(FOUR_TUBE_PRESETS.a);
else if (presetParam === '4tube-i') loadPreset(FOUR_TUBE_PRESETS.i);
else if (presetParam === '4tube-u') loadPreset(FOUR_TUBE_PRESETS.u);
else if (presetParam === 'fant-a') loadPreset(FANT_1970_PRESETS.a);
else if (presetParam === 'fant-u') loadPreset(FANT_1970_PRESETS.u);
else loadPreset(FANT_1970_PRESETS.i);

const contourParam = params.get('contour');
const durParam = Number(params.get('dur'));
if (contourParam || Number.isFinite(durParam) && durParam > 0) {
  applySynthSettings({
    ...state.synth,
    contour: contourParam ? getContourPreset(contourParam) : state.synth.contour,
    durationSec: Number.isFinite(durParam) && durParam > 0 ? durParam : state.synth.durationSec
  });
  if (contourParam) selContour.value = contourParam;
}

if (params.get('illustrate') === '1' && state.acoustics) {
  illustrateModal.hidden = false;
  refreshIllustrateCanvas();
}
