// Geant4 internal units: mm, ns, MeV, rad. Every length in this program is in mm and every energy in MeV.
const kg = 6.241509e24, m = 1000, joule = 6.241509e12, coulomb = 6.241509e18, second = 1e9;
export const UNITS = {
  mm: 1, cm: 10, m, km: 1e6, um: 1e-3, micrometer: 1e-3, micron: 1e-3, mum: 1e-3, nm: 1e-6, nanometer: 1e-6, angstrom: 1e-7, Ang: 1e-7, fm: 1e-12, fermi: 1e-12, pm: 1e-9,
  millimeter: 1, centimeter: 10, meter: m, kilometer: 1e6, inch: 25.4, in: 25.4,
  mm2: 1, cm2: 100, m2: 1e6, mm3: 1, cm3: 1000, m3: 1e9, liter: 1e6, L: 1e6, millimeter3: 1, centimeter3: 1000, meter3: 1e9, barn: 1e-22,
  rad: 1, radian: 1, mrad: 1e-3, milliradian: 1e-3, deg: Math.PI / 180, degree: Math.PI / 180, sr: 1,
  ns: 1, s: 1e9, ms: 1e6, us: 1e3, ps: 1e-3, nanosecond: 1, second: 1e9, picosecond: 1e-3, microsecond: 1e3,
  eV: 1e-6, keV: 1e-3, MeV: 1, GeV: 1e3, TeV: 1e6, PeV: 1e9, electronvolt: 1e-6, kiloelectronvolt: 1e-3, megaelectronvolt: 1, gigaelectronvolt: 1e3,
  kg, g: kg / 1000, mg: kg / 1e6, kilogram: kg, gram: kg / 1000, milligram: kg / 1e6,
  mole: 1, mol: 1, kelvin: 1, bar: 1e5 * 6.241509e12 / 1e9, atmosphere: 101325 * 6.241509e3, pascal: 6.241509e3, hep_pascal: 6.241509e3,
  parsec: 3.0856775807e19, pc: 3.0856775807e19, millibarn: 1e-25, microbarn: 1e-28, nanobarn: 1e-31, picobarn: 1e-34, dL: 1e5, cL: 1e4, mL: 1e3, millimeter2: 1, centimeter2: 100, meter2: 1e6, kilometer2: 1e12, kilometer3: 1e18, km2: 1e12, km3: 1e18, steradian: 1,
  millisecond: 1e6, minute: 60 * second, hour: 3600 * second, day: 86400 * second, year: 365 * 86400 * second, hertz: 1 / second, kilohertz: 1e3 / second, megahertz: 1e6 / second, meV: 1e-9, millielectronvolt: 1e-9, teraelectronvolt: 1e6, petaelectronvolt: 1e9, joule, J: joule,
  eplus: 1, e_SI: 1.602176634e-19, coulomb, ampere: coulomb / second, milliampere: 1e-3 * coulomb / second, microampere: 1e-6 * coulomb / second, nanoampere: 1e-9 * coulomb / second, watt: joule / second, newton: joule / m, megavolt: 1, weber: 1e3, becquerel: 1 / second, curie: 3.7e10 / second, gray: joule / kg,
  tesla: 1e-3, kilogauss: 1e-4, gauss: 1e-7, volt: 1e-6, kilovolt: 1e-3, perCent: 0.01, perThousand: 1e-3, perMillion: 1e-6,
};
// The names that G4SystemOfUnits.hh defines. Other names above are only used in files (inch, Ang, mol): in C++ they would be the project's own.
export const CPP_UNITS = new Set(`ampere angstrom atmosphere bar barn becquerel cL centimeter centimeter2 centimeter3 cm cm2 cm3 coulomb curie day deg degree dL e_SI electronvolt eplus eV fermi g gauss GeV gigaelectronvolt gram gray hep_pascal hertz hour joule kelvin keV kg kiloelectronvolt kilogauss kilogram kilohertz
  kilometer kilometer2 kilometer3 kilovolt km km2 km3 L liter m m2 m3 megaelectronvolt megahertz megavolt meter meter2 meter3 MeV mg microampere microbarn micrometer microsecond milliampere millibarn millielectronvolt milligram millimeter millimeter2 millimeter3 milliradian millisecond minute mL mm mm2 mm3 mole mrad ms
  nanoampere nanobarn nanometer nanosecond newton nm ns parsec pascal pc perCent perMillion perThousand petaelectronvolt PeV picobarn picosecond ps rad radian s second sr steradian teraelectronvolt tesla TeV um us volt watt weber year`.split(/\s+/));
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
  if (Object.hasOwn(MATERIALS, key)) return MATERIALS[key];
  const l = key.toLowerCase(), names = { lead: 'Pb', alumin: 'Al', copper: 'Cu', iron: 'Fe', tungsten: 'W', gold: 'Au', silver: 'Ag', silicon: 'Si', germanium: 'Ge', water: 'WATER', air: 'AIR', vacuum: 'Galactic', galactic: 'Galactic', steel: 'STAINLESS-STEEL', nai: 'SODIUM_IODIDE', csi: 'CESIUM_IODIDE', bgo: 'BGO', glass: 'GLASS_PLATE', concrete: 'CONCRETE', argon: 'Ar', xenon: 'Xe', scint: 'PLASTIC_SC_VINYLTOLUENE', tissue: 'TISSUE_SOFT_ICRP', bone: 'BONE_COMPACT_ICRU' };
  for (const k in names) if (l.includes(k)) return MATERIALS[names[k]];
  let h = 0; for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return [undefined, `hsl(${h % 360} 32% 62%)`];
}
// Density of a Geant4 built-in material. Only names that Geant4 itself defines (G4_...) have one; any other name gives undefined.
export function nistDensity(name) { const m = /^G4_(.+)$/.exec(String(name || '')); return m && Object.hasOwn(MATERIALS, m[1]) ? MATERIALS[m[1]][0] : undefined; }
