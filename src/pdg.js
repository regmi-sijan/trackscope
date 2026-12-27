// Particle names by PDG code, as Geant4 writes them. Quarks, strings and short-lived states appear only in event generator files.
const NAMES = new Map(`0:opticalphoton 1:d~quark -1:anti_d~quark 2:u~quark -2:anti_u~quark 3:s~quark -3:anti_s~quark 4:c~quark -4:anti_c~quark 5:b~quark -5:anti_b~quark 6:t~quark -6:anti_t~quark 11:e- -11:e+
  12:nu_e -12:anti_nu_e 13:mu- -13:mu+ 14:nu_mu -14:anti_nu_mu 15:tau- -15:tau+ 16:nu_tau -16:anti_nu_tau 21:gluon 22:gamma -22:opticalphoton 23:Z0 24:W+ -24:W- 25:Higgs 91:cluster 92:string 93:string
  94:cluster 111:pi0 113:rho0 130:kaon0L 211:pi+ -211:pi- 213:rho+ -213:rho- 221:eta 223:omega 310:kaon0S 311:kaon0 -311:anti_kaon0 313:k_star0 -313:anti_k_star0 321:kaon+ -321:kaon- 323:k_star+
  -323:k_star- 331:eta_prime 333:phi 411:D+ -411:D- 413:D*+ -413:D*- 421:D0 -421:anti_D0 423:D*0 -423:anti_D*0 431:Ds+ -431:Ds- 433:Ds*+ -433:Ds*- 441:etac 443:J/psi 511:B0 -511:anti_B0 513:B*0 521:B+
  -521:B- 523:B*+ 531:Bs0 -531:anti_Bs0 541:Bc+ -541:Bc- 553:Upsilon 1103:dd~diquark -1103:anti~dd~diquark 1114:delta- -1114:anti_delta- 2101:ud~diquark -2101:anti~ud~diquark 2103:ud~diquark
  -2103:anti~ud~diquark 2112:neutron -2112:anti_neutron 2114:delta0 -2114:anti_delta0 2203:uu~diquark -2203:anti~uu~diquark 2212:proton -2212:anti_proton 2214:delta+ -2214:anti_delta+ 2224:delta++
  -2224:anti_delta++ 3101:sd~diquark -3101:anti~sd~diquark 3103:sd~diquark -3103:anti~sd~diquark 3112:sigma- -3112:anti_sigma- 3114:sigma(1385)- -3114:anti_sigma(1385)- 3122:lambda
  -3122:anti_lambda 3201:su~diquark -3201:anti~su~diquark 3203:su~diquark -3203:anti~su~diquark 3212:sigma0 -3212:anti_sigma0 3214:sigma(1385)0 -3214:anti_sigma(1385)0 3222:sigma+
  -3222:anti_sigma+ 3224:sigma(1385)+ -3224:anti_sigma(1385)+ 3303:ss~diquark -3303:anti~ss~diquark 3312:xi- -3312:anti_xi- 3314:xi(1530)- -3314:anti_xi(1530)- 3322:xi0 -3322:anti_xi0 3324:xi(1530)0
  -3324:anti_xi(1530)0 3334:omega- -3334:anti_omega- 4112:sigma_c0 -4112:anti_sigma_c0 4122:lambda_c+ -4122:anti_lambda_c+ 4132:xi_c0 -4132:anti_xi_c0 4212:sigma_c+ -4212:anti_sigma_c+ 4222:sigma_c++
  -4222:anti_sigma_c++ 4232:xi_c+ -4232:anti_xi_c+ 4332:omega_c0 -4332:anti_omega_c0 5112:sigma_b- -5112:anti_sigma_b- 5122:lambda_b -5122:anti_lambda_b 5132:xi_b- -5132:anti_xi_b- 5212:sigma_b0
  -5212:anti_sigma_b0 5222:sigma_b+ -5222:anti_sigma_b+ 5232:xi_b0 -5232:anti_xi_b0 5332:omega_b- -5332:anti_omega_b- 100443:psi(2S) 10000011:adj_e- -10000011:adj_e+ 10000022:adj_gamma
  -20000022:quasi_opticalphoton 90000011:adj_e-_FI 100002212:adj_proton`.split(/\s+/).map(q => { const i = q.indexOf(':'); return [Number(q.slice(0, i)), q.slice(i + 1).replaceAll('~', ' ')]; }));
// Nuclei: 100ZZZAAAI. Geant4 calls the light ones by name.
const LIGHT = { 1000010020: 'deuteron', 1000010030: 'triton', 1000020030: 'He3', 1000020040: 'alpha' };
const EL = 'n H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og'.split(' ');
export function pdgName(code) {
  const c = Number(code), a = Math.abs(c); if (NAMES.has(c)) return NAMES.get(c); if (a < 1e9 || a >= 1e10) return `PDG ${code}`;
  const Z = Math.floor(a / 1e4) % 1000, A = Math.floor(a / 10) % 1000, level = a % 10, name = level ? null : LIGHT[a]; return (c < 0 ? 'anti_' : '') + (name || `${EL[Z] || 'Z' + Z}${A}${level ? '*' : ''}`);
}
