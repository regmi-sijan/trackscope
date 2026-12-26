// Geant4 internal units: mm, ns, MeV, rad. Every length in this program is in mm and every energy in MeV.
const kg = 6.241509e24, m = 1000;
export const UNITS = {
  mm: 1, cm: 10, m, km: 1e6, um: 1e-3, micrometer: 1e-3, micron: 1e-3, mum: 1e-3, nm: 1e-6, nanometer: 1e-6, angstrom: 1e-7, Ang: 1e-7, fm: 1e-12, fermi: 1e-12, pm: 1e-9,
  millimeter: 1, centimeter: 10, meter: m, kilometer: 1e6, inch: 25.4, in: 25.4,
  mm2: 1, cm2: 100, m2: 1e6, mm3: 1, cm3: 1000, m3: 1e9, liter: 1e6, L: 1e6, millimeter3: 1, centimeter3: 1000, meter3: 1e9, barn: 1e-22,
  rad: 1, radian: 1, mrad: 1e-3, milliradian: 1e-3, deg: Math.PI / 180, degree: Math.PI / 180, sr: 1,
  ns: 1, s: 1e9, ms: 1e6, us: 1e3, ps: 1e-3, nanosecond: 1, second: 1e9, picosecond: 1e-3, microsecond: 1e3,
  eV: 1e-6, keV: 1e-3, MeV: 1, GeV: 1e3, TeV: 1e6, PeV: 1e9, electronvolt: 1e-6, kiloelectronvolt: 1e-3, megaelectronvolt: 1, gigaelectronvolt: 1e3,
  kg, g: kg / 1000, mg: kg / 1e6, kilogram: kg, gram: kg / 1000, milligram: kg / 1e6,
  mole: 1, mol: 1, kelvin: 1, bar: 1e5 * 6.241509e12 / 1e9, atmosphere: 101325 * 6.241509e3, pascal: 6.241509e3, hep_pascal: 6.241509e3,
  tesla: 1e-3, kilogauss: 1e-4, gauss: 1e-7, volt: 1e-6, kilovolt: 1e-3, perCent: 0.01, perThousand: 1e-3, perMillion: 1e-6,
};
export const CONSTS = {
  pi: Math.PI, PI: Math.PI, twopi: 2 * Math.PI, halfpi: Math.PI / 2, pi2: Math.PI ** 2, M_PI: Math.PI, M_PI_2: Math.PI / 2, HALFPI: Math.PI / 2, TWOPI: 2 * Math.PI,
  e: Math.E, universe_mean_density: 1e-25 * (kg / 1000) / 1000, Avogadro: 6.02214076e23, c_light: 299.792458, STP_Temperature: 273.15, STP_Pressure: 101325 * 6.241509e3, NTP_Temperature: 293.15,
  kStateUndefined: 0, kStateSolid: 1, kStateLiquid: 2, kStateGas: 3, DBL_MAX: Number.MAX_VALUE,
};
export const G_CM3 = UNITS.g / UNITS.cm3;

// Common materials, used for labels and default colours: density in g/cm3, colour as hex.
export const MATERIALS = {
  Pb: [11.35, '#7d86a0'], Al: [2.699, '#b9c4cf'], Cu: [8.96, '#c9743f'], Fe: [7.874, '#8f8781'], W: [19.3, '#5f6672'], Au: [19.32, '#d8a93a'], Ag: [10.5, '#cdd2d8'], Si: [2.33, '#6a7fa8'], Ge: [5.323, '#8492a8'],
  Ti: [4.54, '#9aa0a6'], Sn: [7.31, '#aab0b5'], U: [18.95, '#5c6b57'], Be: [1.848, '#a9b0a4'], C: [2.0, '#4c4f55'], Ta: [16.654, '#6c7684'], Ni: [8.902, '#a39d8c'], Mo: [10.22, '#8a92a3'], Zn: [7.133, '#a4adb3'],
  Ar: [0.00166, '#9fd3e6'], Xe: [0.00548, '#a4c6ee'], AIR: [0.0012, '#a8cfe6'], Galactic: [1e-25, '#a8b4c0'], WATER: [1.0, '#4d9fe0'], CONCRETE: [2.3, '#a39d92'], 'STAINLESS-STEEL': [8.0, '#969ba0'], BRASS: [8.52, '#c5a24b'],
  SODIUM_IODIDE: [3.667, '#e3dcae'], CESIUM_IODIDE: [4.51, '#d8e08a'], BGO: [7.13, '#d9cfe8'], PLASTIC_SC_VINYLTOLUENE: [1.032, '#8ed0c0'], POLYETHYLENE: [0.94, '#dfe5ea'], PLEXIGLASS: [1.19, '#bfe0ea'], KAPTON: [1.42, '#d29a3a'],
  Pyrex_Glass: [2.23, '#bfe3dc'], GLASS_PLATE: [2.4, '#bfe3dc'], TEFLON: [2.2, '#eceef0'], MYLAR: [1.4, '#d7dde2'], 'A-150_TISSUE': [1.127, '#d99a8c'], TISSUE_SOFT_ICRP: [1.03, '#d99a8c'], BONE_COMPACT_ICRU: [1.85, '#e8dcc0'], BRAIN_ICRP: [1.04, '#d9a2a2'], PbWO4: [8.28, '#c4d2e8'],
};
export function materialInfo(name) {
  const key = String(name || '').replace(/^G4_/, '').replace(/0x[0-9a-f]+$/i, '');
  if (MATERIALS[key]) return MATERIALS[key];
  const l = key.toLowerCase(), names = { lead: 'Pb', alumin: 'Al', copper: 'Cu', iron: 'Fe', tungsten: 'W', gold: 'Au', silver: 'Ag', silicon: 'Si', germanium: 'Ge', water: 'WATER', air: 'AIR', vacuum: 'Galactic', galactic: 'Galactic', steel: 'STAINLESS-STEEL', nai: 'SODIUM_IODIDE', csi: 'CESIUM_IODIDE', bgo: 'BGO', glass: 'GLASS_PLATE', concrete: 'CONCRETE', argon: 'Ar', xenon: 'Xe', scint: 'PLASTIC_SC_VINYLTOLUENE', tissue: 'TISSUE_SOFT_ICRP', bone: 'BONE_COMPACT_ICRU' };
  for (const k in names) if (l.includes(k)) return MATERIALS[names[k]];
  let h = 0; for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return [undefined, `hsl(${h % 360} 32% 62%)`];
}
// Density of a Geant4 built-in material. Only names that Geant4 itself defines (G4_...) have one; any other name gives undefined.
export function nistDensity(name) { const m = /^G4_(.+)$/.exec(String(name || '')); return m ? MATERIALS[m[1]]?.[0] : undefined; }
