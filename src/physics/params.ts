/** Los números de los dos Tesla Model 3: el nuevo (2024, Highland) y el anterior (2017–2023, como era al final). De cada uno, trasera, Gran Autonomía y Performance.
 *
 *  Cada número lleva entre corchetes de dónde sale. La lista completa, con sus direcciones, está en docs/fisica_tesla.md:
 *    [T]    manual del Model 3 2024+ de Tesla            [EPA]  homologación en Estados Unidos (dic-2023 y may-2024)
 *    [EV]   ev-database.org                              [ADAC] ficha y ensayo del club alemán
 *    [AB]   ensayos de AUTO BILD                         [CD] Car and Driver · [ED] Edmunds · [MT] MotorTrend
 *    [BV]   superprueba de Bevolt                        [NHTSA] centro de gravedad medido en 2018
 *    y para el anterior: [TA] manual del Model 3 2017–2023 · [EPA] listas de coches ensayados, 2022 y 2023 · [AZ] Auto Zeitung · [GN] Green NCAP
 *    [cal]  ajustado aquí para que el coche mida lo que miden los ensayos
 *    [est]  estimación razonada en el documento: no hay dato público */
import type { Settings, Version } from '../types.ts';

export const G = 9.81;
/** Pasos de física por segundo. */
export const HZ = 480;
export const DT = 1 / HZ;

/** Un neumático. */
export interface TyreSet {
  /** rozamiento en seco a la carga de referencia: al frenar o acelerar, y de lado */
  muX: number; muY: number;
  /** deslizamiento con el que más agarra: a lo largo (fracción) y de lado (tangente del ángulo) */
  peakX: number; peakY: number;
  /** forma de la curva: cuanto más alta, más pierde al pasarse (1 nada, 1,5 un tercio) */
  shape: number;
  /** carga de referencia, N, y cuánto agarre pierde al doblarla */
  ref: number; fade: number;
  /** agarre que queda con la calle mojada (1 mm de agua, a 60 km/h): a lo largo y de lado */
  wetX: number; wetY: number;
}
/** Un motor con su caja de una sola marcha. */
export interface MotorSet {
  /** par máximo, N m, y potencia máxima, W, en el eje del motor */
  torque: number; power: number;
  /** vueltas (rad/s) desde las que cae la potencia, y parte que ha perdido al llegar a su tope */
  from: number; drop: number;
  /** inercia del rotor, kg m² */
  inertia: number;
}

/** Cuál de los dos: el de 2024, o el de los faros anchos. */
export type Coche = 'nuevo' | 'anterior';

export interface CarParams {
  coche: Coche; version: Version; name: string;
  // ---- masas. La carrocería va sobre los muelles; una esquina = rueda, buje, freno y medio brazo
  bodyMass: number; cornerMass: number;
  /** momentos de inercia del coche entero, kg m²: cabeceo (X), balanceo (Y), giro (Z) */
  Ipitch: number; Iroll: number; Iyaw: number;
  /** centro de gravedad: metros por delante del centro entre ejes, y altura */
  cgY: number; cgZ: number;
  wheelbase: number; /** media vía: la mayor de las dos, y cada eje */ trackHalf: number; half: number[]; yFront: number; yRear: number;
  /** radio con el coche encima (es también el de rodadura) y anchura */
  tyreR: number; tyreW: number;

  // ---- suspensión, por rueda: delante, detrás
  spring: number[]; damperBump: number[]; damperRebound: number[];
  /** a poca velocidad de muelle (balanceo, cabeceo, ondas de la calle) el amortiguador es más firme: cuánto más, y hasta qué m/s */
  damperLow: number; damperKnee: number;
  bumpDeep: number; reboundDeep: number; stopReturn: number; tyreReturn: number;
  /** estabilizadoras, N por metro de diferencia entre izquierda y derecha */
  bar: number[];
  bumpStop: number; droopStop: number; bumpRate: number; bumpDamp: number; droopRate: number;
  /** altura del centro de balanceo de cada eje, m, y tangente con la que los brazos frenan el hundimiento (delante al frenar, detrás al acelerar) */
  rollCentre: number[]; anti: number[];
  tyreRate: number; tyreDamp: number; rimGap: number; rimRate: number; loadMax: number;

  // ---- neumáticos
  tyre: [TyreSet, TyreSet];
  relaxX: number; relaxY: number; wheelInertia: number;
  /** resistencia a rodar: parte de la carga, y lo que sube por cada m/s */
  roll: number; rollV: number;

  // ---- tren eléctrico
  /** motores: delante (null = no lleva) y detrás */
  motors: [MotorSet | null, MotorSet];
  /** vueltas del motor por vuelta de rueda */
  ratio: number; /** lo que llega de motor a rueda */ efficiency: number;
  /** velocidad máxima, m/s: adelante (limitada por programa) y atrás */
  vmax: number; vmaxReverse: number;
  /** energía útil, Wh; potencia que da la batería según la carga: [carga, parte] */
  energy: number; give: number[][];
  /** potencia máxima al recuperar, W; frenada al soltar el pedal, m/s² */
  regenPower: number; regenPull: number;
  /** consumo de referencia para la autonomía, Wh/km; lo que gastan clima, luces y ordenador, W */
  use: number; aux: number;
  /** compatibilidad con piezas del original que preguntan por marchas: una sola */
  top: number[]; topReverse: number;

  // ---- frenos de disco, N m por rueda con el pedal a fondo; el de mano, detrás
  brakeFront: number; brakeRear: number; handbrakeRear: number;
  // ---- aire: media densidad · superficie · coeficiente
  drag: number; liftFront: number; liftRear: number; airY: number; airZ: number;
  // ---- dirección
  /** ángulo medio máximo de las ruedas, rad; grados de volante a cada lado hasta el tope */
  steerMax: number; steerWheelMax: number;
  /** cuánto gira de más la rueda de dentro (parte de lo ideal) */
  ackermann: number;
  /** carrocería para los choques: media anchura, morro y cola (espacio del coche) */
  halfW: number; nose: number; tail: number;
  /** amortiguadores adaptativos: cuánto se endurecen en modo Pista */
  adaptive: number;
}

/** Libras-fuerza por (milla/h)² → N por (m/s)²; y por milla/h → N por m/s. Los ensayos de rodadura de la EPA vienen así. */
const LBF = 4.4482216, C2 = LBF / .44704 ** 2, C1 = LBF / .44704;
/** Masa con la que la EPA midió la rodadura de las tres versiones: 4.250 lb [EPA]. */
const TESTED = 4250 * .45359237 * G;
/** Conductor y lo que lleva encima. */
const DRIVER = 80;

/** Todo lo que comparten las tres. */
const COMMON = {
  coche: 'nuevo' as Coche,
  wheelbase: 2.875 /* [T] */, yFront: 1.4375, yRear: -1.4375,
  damperLow: .95, damperKnee: .11 /* [est] */, bumpDeep: 2.2, reboundDeep: .5, stopReturn: .25, tyreReturn: .25,
  bumpStop: .070, droopStop: .085, bumpRate: 260e3, bumpDamp: 5000, droopRate: 90e3,
  rollCentre: [.070, .110] /* [est] */, anti: [.085, .130] /* [est] */,
  tyreDamp: 420, rimRate: 700e3, loadMax: 34e3,
  relaxX: .10, relaxY: .36 /* [est] */,
  ratio: 9.03 /* [T] */, efficiency: .97 /* [est] */,
  brakeFront: 3400, brakeRear: 1750, handbrakeRear: 3200,
  liftFront: .045, liftRear: .040, airY: .05, airZ: .55 /* [est] */,
  steerMax: .616 /* da el giro de 11,7 m entre bordillos [T] */, steerWheelMax: 385 /* 2,14 vueltas de tope a tope [T] */, ackermann: .62,
  halfW: .924, nose: 2.3055, tail: -2.4145 /* 1.848 de ancho, voladizos de 868 y 977 mm [T] */,
};

/** Neumático de confort 235/45 R18 (Michelin e.Primacy) y el deportivo de la Performance (Pirelli P Zero 4, 235/35 y 275/30 R20) [T][EPA][BV]. Curvas ajustadas a los ensayos [cal]. */
const TOURING: TyreSet = { muX: 1.075, muY: .930, peakX: .105, peakY: .140, shape: 1.46, ref: 4600, fade: .075, wetX: .71, wetY: .74 };
const SPORT_F: TyreSet = { muX: 1.100, muY: 1.010, peakX: .098, peakY: .144, shape: 1.50, ref: 4700, fade: .070, wetX: .73, wetY: .76 };
const SPORT_R: TyreSet = { ...SPORT_F, muX: 1.125, muY: 1.050, peakY: .112 };

/** Potencia que da la batería según lo llena que está: el 80-120 de la Gran Autonomía a 80, 50, 20 y 10 % [BV]; la Performance, que va al límite, pierde un 3 % por cada diez puntos (banco de potencia, foro TMC). */
const EASY = [[0, .15], [.05, .62], [.10, .81], [.20, .94], [.50, .993], [.80, 1], [1, 1]], HARD = [[0, .15], [.05, .55], [.10, .70], [.20, .80], [.50, .885], [.80, .975], [.90, 1], [1, 1]];

const trasera: CarParams = {
  ...COMMON, version: 'trasera', name: 'Model 3 Tracción Trasera',
  // 1.760 kg: 856 delante y 904 detrás [T]
  bodyMass: 1760 + DRIVER - 4 * 43, cornerMass: 43, Ipitch: 2850, Iroll: 600, Iyaw: 3050 /* [est] */, cgY: -.040, cgZ: .463 /* 18,22 pulgadas con conductor [NHTSA] */,
  trackHalf: .792, half: [.792, .792] /* [T] */, tyreR: .327, tyreW: .235,
  spring: [27.0e3, 35.5e3], damperBump: [1500, 1650], damperRebound: [2900, 3100], bar: [17.0e3, 8.0e3] /* [est] */, tyreRate: 250e3, rimGap: .075,
  tyre: [{ ...TOURING, muX: 1.030, muY: .895, peakY: .166 }, { ...TOURING, muX: 1.030, muY: .925, peakY: .126 }], wheelInertia: 1.60, roll: 27.02 * LBF / TESTED, rollV: .2873 * C1 / TESTED /* [EPA] */,
  motors: [null, { torque: 352, power: 192e3, from: 850, drop: .27, inertia: .040 }] /* 192 kW [EPA]; 340 N m según Tesla, 352 [cal] */,
  vmax: 201 / 3.6 /* [EV][ADAC] */, vmaxReverse: 7.5, energy: 60997 /* [EPA] */, give: EASY, regenPower: 62e3, regenPull: 2.06, use: 131 /* [EV] */, aux: 380,
  top: [201 / 3.6], topReverse: 7.5, drag: .0122 * C2 /* [EPA] */, adaptive: 0,
};
const autonomia: CarParams = {
  ...COMMON, version: 'autonomia', name: 'Model 3 Gran Autonomía',
  // 1.823 kg: 921 delante y 902 detrás [T]
  bodyMass: 1823 + DRIVER - 4 * 43, cornerMass: 43, Ipitch: 2950, Iroll: 620, Iyaw: 3150, cgY: .012, cgZ: .463,
  trackHalf: .792, half: [.792, .792], tyreR: .327, tyreW: .235,
  spring: [28.0e3, 36.0e3], damperBump: [1550, 1700], damperRebound: [2950, 3150], bar: [17.5e3, 8.5e3], tyreRate: 250e3, rimGap: .075,
  tyre: [{ ...TOURING, peakY: .164 }, { ...TOURING, muY: .960, peakY: .124 }], wheelInertia: 1.60, roll: 30.98 * LBF / TESTED, rollV: .1596 * C1 / TESTED,
  motors: [{ torque: 190, power: 85e3, from: 950, drop: .45, inertia: .036 }, { torque: 340, power: 191e3, from: 900, drop: .18, inertia: .040 }] /* 85 y 191 kW [EPA]; par trasero [T] */,
  vmax: 201 / 3.6, vmaxReverse: 7.5, energy: 78613, give: EASY, regenPower: 85e3, regenPull: 2.06, use: 144, aux: 380,
  top: [201 / 3.6], topReverse: 7.5, drag: .0141 * C2, adaptive: 0,
};
const performance: CarParams = {
  ...COMMON, version: 'performance', name: 'Model 3 Performance',
  // 1.851 kg: 932 delante y 919 detrás [T]; 12 mm más baja [T]
  bodyMass: 1851 + DRIVER - 4 * 47, cornerMass: 47, Ipitch: 2980, Iroll: 620, Iyaw: 3180, cgY: .010, cgZ: .452,
  trackHalf: .791, half: [.791, .780], tyreR: .329, tyreW: .235,
  spring: [38.0e3, 45.0e3], damperBump: [2100, 2250], damperRebound: [3700, 3900], bar: [21.0e3, 13.0e3], tyreRate: 285e3, rimGap: .060,
  tyre: [SPORT_F, SPORT_R], wheelInertia: 1.85, roll: 39.03 * LBF / TESTED, rollV: .3014 * C1 / TESTED,
  motors: [{ torque: 241, power: 98e3, from: 950, drop: .45, inertia: .036 }, { torque: 500, power: 282e3, from: 1050, drop: .16, inertia: .046 }] /* 98 y 282 kW [EPA]; 741 N m entre los dos [EV] */,
  vmax: 262 / 3.6, vmaxReverse: 7.5, energy: 80118, give: HARD, regenPower: 90e3, regenPull: 2.06, use: 150, aux: 380,
  top: [262 / 3.6], topReverse: 7.5, drag: .0143 * C2, adaptive: .30,
};
export const CARS: Record<Version, CarParams> = { trasera, autonomia, performance };

// ---------------------------------------------------------------- el anterior, 2021 a 2023
/** Lo que comparten las tres del anterior. Lo que no está aquí es igual que en el nuevo: batalla, reducción, frenos y centro de gravedad (que se midió en este).
 *  Suspensión: Tesla ablandó los muelles del nuevo y le puso amortiguadores que ceden con los golpes rápidos; el ADAC pasó la nota de 3,2 a 2,5, y para Edmunds la Performance anterior «castiga» y la nueva no. Nadie da la cifra [est]:
 *  en un golpe rápido, un 40 % más de amortiguador que la misma versión del nuevo; despacio, en balanceo y cabeceo, el mismo. Muelles un 15 % más duros que los del nuevo; los de la Performance anterior son parientes de los de su Gran Autonomía. */
const ANTES = {
  ...COMMON, coche: 'anterior' as Coche,
  damperLow: .39 /* [est] */,
  steerMax: .622 /* 11,6 m entre bordillos [TA] */, steerWheelMax: 360 /* 2,00 vueltas [TA] */,
  halfW: .925, nose: 2.2785, tail: -2.4155 /* 1.850 mm de ancho, voladizos de 841 y 978 [TA] */,
  trackHalf: .790, half: [.790, .790] /* [TA] */,
};
/** Goma de verano de serie: Michelin Pilot Sport 4 235/45 R18, y en la Performance Pirelli P Zero o Michelin PS4S 235/35 R20 en las cuatro ruedas. Agarre ajustado a los ensayos [cal]. */
const VERANO: TyreSet = { ...TOURING, muX: 1.150, muY: .960, wetX: .73, wetY: .76 };
const VERANO20: TyreSet = { ...SPORT_F, muX: 1.140, muY: 1.020 };

const traseraA: CarParams = {
  ...ANTES, version: 'trasera', name: 'Model 3 anterior, Tracción Trasera',
  // batería LFP. 1.751 kg: 844 delante y 907 detrás [TA]
  bodyMass: 1751 + DRIVER - 4 * 43, cornerMass: 43, Ipitch: 2850, Iroll: 600, Iyaw: 3050, cgY: -.052, cgZ: .463,
  tyreR: .327, tyreW: .235,
  spring: [31.0e3, 41.0e3], damperBump: [2100, 2310], damperRebound: [4060, 4340], bar: [17.0e3, 8.0e3], tyreRate: 250e3, rimGap: .075,
  tyre: [{ ...VERANO, peakY: .166 }, { ...VERANO, peakY: .126 }], wheelInertia: 1.60, roll: 37.17 * LBF / TESTED, rollV: .047 * C1 / TESTED /* [EPA] */,
  motors: trasera.motors /* el mismo: 192 kW en las dos listas [EPA], 208 kW y 353 N m [GN] */,
  vmax: 225 / 3.6 /* [TA][ADAC] */, vmaxReverse: 7.5, energy: 61000 /* [GN] */, give: EASY, regenPower: 62e3, regenPull: 2.06, use: 143 /* [EV] */, aux: 380,
  top: [225 / 3.6], topReverse: 7.5, drag: .0144 * C2 /* [EPA] */, adaptive: 0,
};
const autonomiaA: CarParams = {
  ...ANTES, version: 'autonomia', name: 'Model 3 anterior, Gran Autonomía',
  // 1.834 kg: 919 delante y 915 detrás [TA]
  bodyMass: 1834 + DRIVER - 4 * 43, cornerMass: 43, Ipitch: 2950, Iroll: 620, Iyaw: 3150, cgY: .003, cgZ: .463,
  tyreR: .327, tyreW: .235,
  spring: [32.0e3, 41.5e3], damperBump: [2170, 2380], damperRebound: [4130, 4410], bar: [17.5e3, 8.5e3], tyreRate: 250e3, rimGap: .075,
  tyre: [{ ...VERANO, peakY: .164 }, { ...VERANO, muY: .990, peakY: .124 }], wheelInertia: 1.60, roll: 34.08 * LBF / TESTED, rollV: .2413 * C1 / TESTED,
  motors: autonomia.motors /* los mismos: 276 kW en 2023 y en 2024 [EPA], 324 kW y 493 N m los dos [AZ][ADAC] */,
  vmax: 233 / 3.6 /* [AZ] */, vmaxReverse: 7.5, energy: 79000 /* [AZ] */, give: EASY, regenPower: 85e3, regenPull: 2.06, use: 155, aux: 380,
  top: [233 / 3.6], topReverse: 7.5, drag: .0129 * C2, adaptive: 0,
};
const performanceA: CarParams = {
  ...ANTES, version: 'performance', name: 'Model 3 anterior, Performance',
  // 1.834 kg: 919 delante y 915 detrás [TA]; 2 mm más baja [TA]. Sin amortiguadores adaptativos
  bodyMass: 1834 + DRIVER - 4 * 47, cornerMass: 47, Ipitch: 2980, Iroll: 620, Iyaw: 3150, cgY: .003, cgZ: .461,
  tyreR: .329, tyreW: .235,
  spring: [35.0e3, 44.0e3], damperBump: [2940, 3150], damperRebound: [5180, 5460], bar: [18.5e3, 9.5e3] /* [est] */, tyreRate: 285e3, rimGap: .060,
  tyre: [VERANO20, { ...VERANO20, muY: 1.050, peakY: .114 }], wheelInertia: 1.85, roll: 49.01 * LBF / TESTED, rollV: -.2001 * C1 / TESTED,
  // par: 660 N m entre los dos [AB][AZ]. Potencia y caída, ajustadas a la curva de 0 a 200 de AUTO BILD [cal]: 336 kW a 80 km/h (la EPA apunta 321) y 235 a 200. Pierde fuelle bastante antes que el nuevo
  motors: [{ torque: 240, power: 112e3, from: 650, drop: .50, inertia: .036 }, { torque: 420, power: 224e3, from: 650, drop: .42, inertia: .046 }],
  vmax: 262 / 3.6 /* 261 [TA] */, vmaxReverse: 7.5, energy: 78000 /* [AZ] */, give: HARD, regenPower: 85e3, regenPull: 2.06, use: 163, aux: 380,
  top: [262 / 3.6], topReverse: 7.5, drag: .0200 * C2, liftFront: .070, liftRear: .0625 /* el nuevo levanta un 36 % menos, según Tesla */, adaptive: 0,
};
/** Los dos coches con sus tres versiones. */
export const GARAJE: Record<Coche, Record<Version, CarParams>> = { nuevo: CARS, anterior: { trasera: traseraA, autonomia: autonomiaA, performance: performanceA } };
/** El coche por defecto. Quien solo necesita medidas para pintar (ejes, vías, radio) puede usar este: entre versiones cambian menos de 3 cm. */
export const CAR: CarParams = performance;

/** Lo que cambian los ajustes de aceleración. `share` y `power`: parte del par y vatios como mucho; `rise`: segundos de nada a todo; `curve`: forma del pedal (más de 1 = suave al principio).
 *  Relajada: Bevolt midió 7,66 s de 0 a 100 y unos 160 kW [BV]. Insana, solo la Performance: el coche entero. Estándar en la Performance: Tesla no dice cuánto quita [est]. */
export interface AccelSet { share: number; power: number; rise: number; curve: number }
const ACCEL_NUEVO: Record<Version, Record<Settings['accel'], AccelSet>> = {
  trasera: { relajada: { share: .80, power: 118e3, rise: .40, curve: 1.55 }, estandar: { share: 1, power: 1e9, rise: .16, curve: 1.25 }, insana: { share: 1, power: 1e9, rise: .16, curve: 1.25 } },
  autonomia: { relajada: { share: .66, power: 155e3, rise: .40, curve: 1.55 }, estandar: { share: 1, power: 1e9, rise: .16, curve: 1.25 }, insana: { share: 1, power: 1e9, rise: .16, curve: 1.25 } },
  performance: { relajada: { share: .47, power: 157e3, rise: .40, curve: 1.6 }, estandar: { share: .80, power: 300e3, rise: .18, curve: 1.3 }, insana: { share: 1, power: 1e9, rise: .09, curve: 1.1 } },
};
/** La trasera y la Gran Autonomía anteriores llevan los mismos motores y los mismos modos. La Performance anterior solo tiene dos, relajada y deportiva [TA]: aquí «estándar» e «insana» son la deportiva, el coche entero. */
export const ACCEL: Record<Coche, typeof ACCEL_NUEVO> = { nuevo: ACCEL_NUEVO, anterior: { ...ACCEL_NUEVO, performance: { relajada: { share: .52, power: 157e3, rise: .40, curve: 1.6 }, estandar: { share: 1, power: 1e9, rise: .09, curve: 1.1 }, insana: { share: 1, power: 1e9, rise: .09, curve: 1.1 } } } };

/** Manos y pies de quien conduce, ver driver.ts. `help` es la ayuda de dirección de los ajustes, 0 … 1. */
export const HANDS = {
  // ---- teclado: segundos de nada a todo el giro (despacio y deprisa), de vuelta a nada, y de un lado al otro (por mitad)
  press: .40, pressFast: .42, release: .22, over: .18,
  /** forma: más de 1 = un toque corto gira poco */
  curve: 1.12,
  /** con la tecla a fondo: parte del agarre de lado de las ruedas delanteras que se pide */
  share: .93, /** y lo que baja a alta velocidad (del todo a 215 km/h) */ shareFast: .38,
  /** palanca del mando: forma y retraso, s */
  stick: 1.55, stickLag: .045,
  /** volante de verdad conectado: retraso, s */
  wheelLag: .012,
  /** lo que tarda en ir de recto a tope con el coche parado: vueltas de volante por segundo que dan unas manos */
  turn: 1.7,
  // ---- cola suelta: ángulo desde el que contravolantea, rad (con menos ayuda, más; con la tecla hacia dentro, más), y con cuánta fuerza
  catchFrom: .10, catchFree: .10, dare: .30, catch: .55, catchHelp: .35,
  /** al volver la cola: segundos hasta quedar recta, y reparto entre aguantar y acompañar */
  back: .7, hold: .85, meet: 1.7, push: .75,
  /** las manos corrigen la diferencia entre el giro que piden y el que lleva el coche (rad por rad/s) */
  calm: .055, calmHelp: .09, /** y cuánto más a alta velocidad, cuando la cola tiene poca calma propia */ calmFast: 1.2,
  /** sin tecla y casi alineado con la calle: endereza un poco. Fuerza máxima en g; ángulo hasta el que actúa, rad; segundos */
  lane: .10, laneFrom: .20, laneTime: 1.3,
  /** velocidad máxima de las ruedas delanteras, rad/s, y retraso, s */
  rate: 3.4, lag: .030,
  // ---- pedales con teclas: segundos hasta el punto muerto del pedal, de ahí a fondo, y al soltar; el freno
  gasIn: .05, gas: .62, /** ritmo del pie al empezar a apretar y al llegar a fondo, en veces de lo anterior: a fondo en 0,43 s */ kick: 2.4, ease: .8, gasOut: .10, gasEnd: .16, brakeIn: .06, brake: .34, brakeOff: .10,
};
export type HandParams = typeof HANDS;

/** Lo que cambia el ajuste de dirección: el Model 3 solo cambia el peso del volante, no la desmultiplicación [T]. Sin fuerza en las manos, aquí cambia lo deprisa que giran y cuánto piden. */
export const STEERING: Record<Settings['steering'], { time: number; share: number; curve: number }> = { confort: { time: 1.18, share: .90, curve: 1.12 }, estandar: { time: 1, share: 1, curve: 1 }, deportiva: { time: .84, share: 1.05, curve: .92 } };

/** Volante en grados para un ángulo de las ruedas delanteras. */
export function wheelDegrees(steer: number, p: CarParams = CAR): number { return Math.max(-1, Math.min(1, steer / p.steerMax)) * p.steerWheelMax; }
