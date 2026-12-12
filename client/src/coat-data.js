// M.3f: the Lumen's long coat and trousers (procedural geometry, coat.js). Lengths are in model units (metres before the
// model scale), measured from the pelvis bone; the numbers are tunables, not logic.
export const COAT = {
  lumen: {
    color: 0x4a5670,          // slate research coat (the faction look recolours it by luminance like the other garments)
    trouserColor: 0x2c3342,
    segments: 18,             // panels around
    rings: 7,                 // rings from the waist to the hem
    waistUp: 0.10,            // waist ring height above the pelvis bone
    waistRX: 0.205, waistRZ: 0.15,   // half width and half depth at the waist
    hemRX: 0.36, hemRZ: 0.30,        // and at the hem (a flare)
    hemBelowKnee: 0.24,       // the hem hangs this far under the knee joint
    flare: 1.4,               // exponent of the flare from waist to hem (>1: stays slim at the hips)
    legClear: 0.075,          // the front and back panels stay this far outside the legs
    // cloth sway: the hem follows the body's velocity (model-local) through a damped spring
    dragFront: 0.020,         // metres of hem lag per m/s of forward speed (backwards motion lifts it forwards)
    dragSide: 0.014,
    maxSway: 0.22,            // limit of the lag
    spring: 38,               // rad^2/s^2
    damping: 0.55,            // damping ratio
    lift: 0.35,               // how much of the sway raises the hem (the cloth keeps its length)
    flutter: 0.012,           // m of hem ripple at a full run
    flutterRate: 11,          // rad/s per ... of speed fraction
    flutterSpeed: 8,          // m/s of a full flutter
  },
};
// Trouser tubes on the leg bones (radius in model units: top of the thigh, knee, calf, ankle).
export const LEGWEAR = {
  lumen: { thigh: [0.125, 0.080], shin: [0.092, 0.056], backShift: 0.012, seg: 10 },
};
