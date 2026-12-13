'use strict';
function validatePowerLimit(watts, limits) {
  const value = Number(watts);
  if (!Number.isFinite(value)) return { ok: false, error: 'GPU power limit must be a finite number.' };
  if (!limits || !Number.isFinite(Number(limits.minW)) || !Number.isFinite(Number(limits.maxW)))
    return { ok: false, error: 'No valid GPU power-limit range is available.' };
  const rounded = Math.round(value);
  if (rounded < Number(limits.minW) || rounded > Number(limits.maxW))
    return { ok: false, error: `Allowed range is ${limits.minW}-${limits.maxW} W.` };
  return { ok: true, value: rounded };
}
function validateClockRange(minMHz, maxMHz) {
  const min = Number(minMHz), max = Number(maxMHz);
  if (!Number.isFinite(min) || !Number.isFinite(max) || min < 100 || max > 5000 || min > max)
    return { ok: false, error: 'Clock range must be between 100 and 5000 MHz, with minimum not above maximum.' };
  return { ok: true, min: Math.round(min), max: Math.round(max) };
}
module.exports = { validatePowerLimit, validateClockRange };
