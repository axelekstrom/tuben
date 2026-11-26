/** Minimal complex arithmetic for the frequency-domain tube models. */
export interface Cx {
  re: number;
  im: number;
}

export const cx = (re: number, im = 0): Cx => ({ re, im });
export const cadd = (a: Cx, b: Cx): Cx => ({ re: a.re + b.re, im: a.im + b.im });
export const csub = (a: Cx, b: Cx): Cx => ({ re: a.re - b.re, im: a.im - b.im });
export const cmul = (a: Cx, b: Cx): Cx => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
export const cscale = (a: Cx, k: number): Cx => ({ re: a.re * k, im: a.im * k });
export function cdiv(a: Cx, b: Cx): Cx {
  const d = b.re * b.re + b.im * b.im;
  return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
}
export const cinv = (a: Cx): Cx => cdiv({ re: 1, im: 0 }, a);
export const cabs2 = (a: Cx) => a.re * a.re + a.im * a.im;
/** Principal square root (Re ≥ 0). */
export function csqrt(a: Cx): Cx {
  const r = Math.hypot(a.re, a.im);
  if (r === 0) return { re: 0, im: 0 };
  const u = Math.sqrt(0.5 * (r + a.re));
  const v = Math.sqrt(Math.max(0, 0.5 * (r - a.re)));
  return { re: u, im: a.im >= 0 ? v : -v };
}
export function ccosh(a: Cx): Cx {
  const x = Math.max(-40, Math.min(40, a.re));
  return { re: Math.cosh(x) * Math.cos(a.im), im: Math.sinh(x) * Math.sin(a.im) };
}
export function csinh(a: Cx): Cx {
  const x = Math.max(-40, Math.min(40, a.re));
  return { re: Math.sinh(x) * Math.cos(a.im), im: Math.cosh(x) * Math.sin(a.im) };
}
