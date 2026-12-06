export interface CalcResult {
  expression: string;
  answer: string;
  kind: "Math" | "Unit Conversion";
}

const LENGTH_TO_M: Record<string, number> = {
  mm: 0.001,
  cm: 0.01,
  m: 1,
  km: 1000,
  in: 0.0254,
  inch: 0.0254,
  inches: 0.0254,
  ft: 0.3048,
  feet: 0.3048,
  yd: 0.9144,
  mi: 1609.344,
  mile: 1609.344,
  miles: 1609.344,
};

const MASS_TO_G: Record<string, number> = {
  mg: 0.001,
  g: 1,
  kg: 1000,
  oz: 28.349523125,
  lb: 453.59237,
  lbs: 453.59237,
};

const DATA_TO_B: Record<string, number> = {
  b: 1,
  kb: 1024,
  mb: 1024 ** 2,
  gb: 1024 ** 3,
  tb: 1024 ** 4,
};

function formatNum(n: number): string {
  if (!Number.isFinite(n)) return "";
  if (Math.abs(n - Math.round(n)) < 1e-9) return String(Math.round(n));
  return Number(n.toFixed(6)).toString();
}

function tryUnitConversion(raw: string): CalcResult | null {
  const m = raw
    .trim()
    .toLowerCase()
    .match(/^(-?\d+(?:\.\d+)?)\s*([a-z]+)\s+(?:to|in)\s+([a-z]+)$/);
  if (!m) return null;
  const val = parseFloat(m[1]);
  const from = m[2];
  const to = m[3];

  // Temperature
  const isTemp = (u: string) => ["c", "f", "k", "celsius", "fahrenheit", "kelvin"].includes(u);
  if (isTemp(from) && isTemp(to)) {
    const fKey = from[0];
    const tKey = to[0];
    let celsius = val;
    if (fKey === "f") celsius = ((val - 32) * 5) / 9;
    else if (fKey === "k") celsius = val - 273.15;

    let out = celsius;
    if (tKey === "f") out = (celsius * 9) / 5 + 32;
    else if (tKey === "k") out = celsius + 273.15;
    return {
      expression: `${val} ${from.toUpperCase()} → ${to.toUpperCase()}`,
      answer: `${formatNum(out)} °${tKey.toUpperCase()}`,
      kind: "Unit Conversion",
    };
  }

  for (const table of [LENGTH_TO_M, MASS_TO_G, DATA_TO_B]) {
    if (from in table && to in table) {
      const out = (val * table[from]) / table[to];
      return {
        expression: `${val} ${from} → ${to}`,
        answer: `${formatNum(out)} ${to}`,
        kind: "Unit Conversion",
      };
    }
  }
  return null;
}

export function evaluateSpotlightMath(query: string): CalcResult | null {
  const trimmed = query.trim();
  if (trimmed.length < 2) return null;

  const conv = tryUnitConversion(trimmed);
  if (conv) return conv;

  // Must look like a math expression (contains an operator or math function)
  if (!/[+\-*/^%()]|\b(sqrt|sin|cos|tan|log|abs)\b/i.test(trimmed)) {
    return null;
  }
  // Allow only safe characters
  if (!/^[0-9a-zA-Z\s+\-*/^%().,]+$/.test(trimmed)) {
    return null;
  }

  try {
    const sanitized = trimmed
      .replace(/\^/g, "**")
      .replace(/\bpi\b/gi, "Math.PI")
      .replace(/\be\b/gi, "Math.E")
      .replace(/\b(sqrt|sin|cos|tan|abs|log|round|floor|ceil)\b/gi, (_, fn: string) => `Math.${fn.toLowerCase()}`);

    // Reject any remaining unknown identifiers
    const withoutMath = sanitized.replace(/Math\.[A-Za-z]+/g, "");
    if (/[a-zA-Z_]/.test(withoutMath)) return null;

    const fn = new Function(`"use strict"; return (${sanitized});`);
    const result = fn();
    if (typeof result === "number" && Number.isFinite(result)) {
      return {
        expression: trimmed,
        answer: formatNum(result),
        kind: "Math",
      };
    }
  } catch {
    return null;
  }
  return null;
}
