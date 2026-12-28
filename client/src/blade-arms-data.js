// Written by tools/blade-solve.mjs: do not edit. The joints of the arm for every pose of blade-moves-data.js (arm-pose.js says what the angles are; radians, metres).

/** The poses this was worked out from (blade-pose.js poseHash). */
export const SOLVED_FROM = '90c9119b';

/** The arms the poses were solved for, in rig axes from the chest, how the weapons lie in the hand, and the eye's shoulders. */
export const ARM_RIG = {size: 1.06, rest: {yaw: -0.22, lean: 0.3}, hands: {r: {a: 0.2675, b: 0.2722, up: [-0.6614,-0.75,-0.0007], lo: [-0.5036,-0.4819,0.717], hinge: [-0.7475,0.6592,-0.0819], along: [-0.4241,-0.4786,0.7688], palm: [0.7527,-0.6583,0.0055], center: [-0.0158,-0.0649,0.0714], shoulder: [-0.2293,0.2483,0.0456]}, l: {a: 0.2675, b: 0.2722, up: [0.6614,-0.75,-0.0007], lo: [0.5036,-0.4819,0.717], hinge: [-0.7475,-0.6592,0.0819], along: [0.4241,-0.4786,0.7688], palm: [-0.7527,-0.6583,0.0055], center: [0.0158,-0.0649,0.0714], shoulder: [0.2293,0.2483,0.0456]}}, holds: {light: {p: [0.012,0,0.002], along: [0,-1,-0.3], palm: [-1,0,0], fit: {nominal: {at: [0.03329,0.0909,0.02312], q: [0.31926,0.88858,-0.3062,0.12143], joints: []}}}, steady: {p: [0.012,0,0.002], along: [0,-1,-0.3], palm: [-1,0,0], fit: {nominal: {at: [0.03526,0.09969,0.02344], q: [0.3517,0.90611,-0.20701,0.11141], joints: []}}}, heavy: {p: [0.014,0,0], along: [0,-1,-0.3], palm: [-1,0,0], fit: {nominal: {at: [0.051,0.08757,0.01933], q: [0.37423,0.87074,-0.30449,0.0951], joints: []}}}}, view: {light: {size: 0.9, shoulder: [-0.3778,-0.1333,-0.0222]}, steady: {size: 0.9, shoulder: [-0.3778,-0.1333,-0.0222]}, heavy: {size: 0.85, shoulder: [-0.4,-0.1412,-0.0235]}}};

export const ARM_KEYS = {
  light: {
    body: {
      ready: {arm: [-0.0193,-0.3311,0.2657], pole: [-0.6451,-0.455,-0.6138], roll: -0.5222, flex: 0.1771, radial: -0.1879, slant: 0, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
      guard: {arm: [-0.0426,-0.1938,0.3183], pole: [-0.8313,-0.4183,-0.366], roll: -0.2062, flex: 0.1958, radial: -0.1226, slant: 0.3868, flare: 0, off: [0.2047,0.1904,0.4367], poleL: [0.8821,-0.4511,-0.1356], spinL: 0, flatL: 0.5305, slantL: -0.0181, rollL: 1.021, flexL: -0.246, radialL: 0.0971, flareL: 0},
      stagger: [
        {arm: [-0.1955,-0.2814,0.148], pole: [0.3677,-0.6201,-0.693], roll: -0.9743, flex: -0.6301, radial: -0.0172, slant: 0.3945, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        {arm: [-0.2159,-0.3524,0.1886], pole: [0.3116,-0.5896,-0.7452], roll: -1.0088, flex: -0.613, radial: -0.42, slant: 0.4752, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        {arm: [-0.07,-0.3648,0.1866], pole: [-0.353,-0.3716,-0.8586], roll: -0.9909, flex: -0.5656, radial: -0.4617, slant: 0.515, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
      ],
      moves: {
        cutA: [
          {arm: [-0.1677,0.01,0.1282], pole: [-0.2502,-0.9343,-0.2541], roll: -1.009, flex: -0.5755, radial: -0.1447, slant: 0.4184, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.2098,0.0464,0.1047], pole: [-0.1732,-0.981,0.0878], roll: -1.0266, flex: -0.5766, radial: -0.2772, slant: 0.4072, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.1165,-0.2019,0.2571], pole: [-0.4767,-0.7833,-0.399], roll: -1.0376, flex: -0.3107, radial: -0.3534, slant: 0.5349, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.2148,-0.2893,0.1803], pole: [-0.7653,-0.6347,-0.1068], roll: -1.0338, flex: -0.0124, radial: -0.5226, slant: 0.5592, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.2817,-0.3394,0.1286], pole: [-0.7801,-0.6219,0.068], roll: -0.9889, flex: 0.184, radial: -0.5251, slant: 0.5607, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        cutB: [
          {arm: [0.2635,-0.074,0.0827], pole: [-0.3308,-0.9135,0.2369], roll: 0.4999, flex: 0.1954, radial: -0.4264, slant: 0.5328, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.2684,-0.0635,0.0381], pole: [-0.2612,-0.9089,0.3251], roll: 0.8933, flex: 0.2041, radial: -0.4072, slant: 0.5532, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0637,-0.1499,0.3049], pole: [0.057,-0.9007,-0.4308], roll: 1.0779, flex: 0.3199, radial: -0.4288, slant: 0.5605, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.2267,-0.1771,0.436], pole: [0.6384,-0.7695,0.0194], roll: 0.9927, flex: -0.1419, radial: -0.5263, slant: 0.5615, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.2479,-0.208,0.4135], pole: [0.3472,-0.9047,-0.2469], roll: 0.0911, flex: -0.5683, radial: -0.5254, slant: 0.56, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        heavy: [
          {arm: [0.0405,0.1226,0.2897], pole: [-0.7978,-0.5071,0.3261], roll: -0.978, flex: -0.5234, radial: -0.1261, slant: 0.4631, flare: 0, off: [-0.0515,0.2812,0.3279], poleL: [0.4417,-0.4522,0.7749], spinL: 4.7364, flatL: 0, slantL: 0.4176, rollL: -0.9966, flexL: -0.5771, radialL: -0.067, flareL: 0},
          {arm: [0.0601,0.3697,0.2608], pole: [-0.821,-0.2338,0.5208], roll: -1.0056, flex: 0.2361, radial: 0.1603, slant: 0.1447, flare: 0, off: [-0.0047,0.5453,0.2831], poleL: [0.7127,0.1417,0.687], spinL: 4.9146, flatL: 0, slantL: 0.3807, rollL: -0.9699, flexL: -0.5611, radialL: -0.0008, flareL: 0},
          {arm: [0.1728,-0.1285,0.376], pole: [-0.3739,-0.9166,-0.1414], roll: -1.0332, flex: -0.5191, radial: -0.4312, slant: 0.5604, flare: 0, off: [0.069,0.0246,0.4383], poleL: [0.3938,-0.8527,-0.3433], spinL: 4.797, flatL: 0, slantL: 0.5598, rollL: -1.0965, flexL: -0.635, radialL: -0.4434, flareL: 0},
          {arm: [0.177,-0.3005,0.2613], pole: [-0.3425,-0.7232,-0.5997], roll: -1.0398, flex: -0.5087, radial: -0.4669, slant: 0.5611, flare: 0, off: [0.0771,-0.1238,0.365], poleL: [0.3782,-0.5589,-0.738], spinL: 4.8142, flatL: 0, slantL: 0.5586, rollL: -1.0826, flexL: -0.622, radialL: -0.4602, flareL: 0},
          {arm: [0.1795,-0.3071,0.2281], pole: [-0.3991,-0.6856,-0.6088], roll: -0.9979, flex: -0.6284, radial: -0.4708, slant: 0.5502, flare: 0, off: [0.0786,-0.1339,0.3337], poleL: [0.4152,-0.4817,-0.7717], spinL: 4.9645, flatL: 0, slantL: 0.5404, rollL: -1.0664, flexL: -0.608, radialL: -0.4501, flareL: 0},
        ],
        lunge: [
          {arm: [-0.1566,-0.2097,0.0858], pole: [-0.452,-0.0271,-0.8916], roll: -0.9446, flex: 0.0916, radial: -0.4098, slant: 0.4654, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.183,-0.1907,0.053], pole: [-0.3712,0.0997,-0.9232], roll: -0.9644, flex: 0.1955, radial: -0.3866, slant: 0.4346, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0308,-0.187,0.22], pole: [-0.7174,-0.4781,-0.5067], roll: -1.0637, flex: -0.5599, radial: -0.4978, slant: 0.5592, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.0178,-0.1844,0.4172], pole: [-0.5962,-0.7434,-0.3031], roll: -1.1396, flex: -0.3041, radial: -0.5254, slant: 0.5636, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.0133,-0.1634,0.4977], pole: [-0.5235,-0.8136,-0.2532], roll: -1.0291, flex: -0.0105, radial: -0.523, slant: 0.561, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.0144,-0.1709,0.494], pole: [-0.5344,-0.8035,-0.2624], roll: -0.9735, flex: -0.0361, radial: -0.5001, slant: 0.5558, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        cast: [
          {arm: [-0.0969,-0.3775,0.0379], pole: [-0.5216,0.0484,-0.8518], roll: -0.4707, flex: 0.1898, radial: 0.279, slant: -0.141, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0831,-0.3657,0.1028], pole: [-0.534,-0.1142,-0.8377], roll: -0.7302, flex: 0.2045, radial: 0.2083, slant: -0.0474, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0825,-0.3654,0.1149], pole: [-0.5294,-0.1434,-0.8361], roll: -0.7304, flex: 0.1847, radial: 0.195, slant: -0.03, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
      },
    },
    view: {
      ready: {arm: [0.0386,-0.164,0.5149], pole: [0.2934,0.3493,0.8899], roll: -0.577, flex: 0.1988, radial: -0.3755, slant: 0.4116, flare: 0.0002, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
      guard: {arm: [0.0266,-0.1574,0.4814], pole: [0.3496,0.2803,0.894], roll: -0.2151, flex: 0.2579, radial: 0.0302, slant: 0.3913, flare: 0.8631, off: [-0.2748,-0.1196,0.5273], poleL: [-0.1259,0.7647,0.6319], spinL: 0, flatL: -0.0274, slantL: -0.2594, rollL: 0.1383, flexL: -0.586, radialL: 0.071, flareL: 1},
      stagger: [
        {arm: [-0.0405,-0.1475,0.3486], pole: [-0.0118,0.4591,0.8883], roll: -0.9803, flex: -0.5923, radial: -0.1777, slant: 0.41, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        {arm: [-0.0466,-0.192,0.3576], pole: [-0.1996,0.3281,0.9233], roll: -1.0388, flex: -0.6039, radial: -0.3853, slant: 0.4485, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        {arm: [-0.0057,-0.1889,0.4324], pole: [0.2182,0.1529,0.9639], roll: -0.9178, flex: -0.3829, radial: -0.4587, slant: 0.4907, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
      ],
      moves: {
        cutA: [
          {arm: [0.0113,-0.0539,0.4714], pole: [0.1868,0.5485,0.8151], roll: -0.735, flex: -0.3096, radial: 0.0814, slant: 0.387, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.002,-0.0242,0.4616], pole: [0.1241,0.653,0.7471], roll: -0.8561, flex: -0.408, radial: 0.178, slant: 0.3811, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.2172,-0.0566,0.5505], pole: [0.4172,0.316,0.8521], roll: -1.0974, flex: -0.3124, radial: -0.5241, slant: 0.5642, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.4525,-0.0836,0.5161], pole: [0.4666,0.0832,0.8805], roll: -0.5397, flex: 0.3629, radial: -0.5044, slant: 0.5596, flare: 1, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.556,-0.1583,0.4858], pole: [0.7087,-0.119,0.6954], roll: -0.3913, flex: 0.3594, radial: -0.524, slant: 0.5606, flare: 0.9111, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        cutB: [
          {arm: [0.4319,-0.019,0.4401], pole: [0.4361,0.6251,0.6473], roll: -0.3355, flex: 0.1857, radial: -0.2719, slant: 0.3889, flare: 0.6898, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.4614,-0.017,0.4211], pole: [0.4898,0.6535,0.577], roll: -0.2954, flex: 0.1792, radial: -0.0395, slant: 0.3847, flare: 0.7248, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.3039,-0.0485,0.5477], pole: [-0.2001,0.2673,0.9426], roll: -0.1507, flex: 0.0058, radial: -0.4982, slant: 0.5609, flare: 0.93, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.082,-0.0577,0.5065], pole: [-0.2233,0.0613,0.9728], roll: -0.5321, flex: -0.6299, radial: -0.524, slant: 0.5598, flare: 0.0489, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0598,-0.0766,0.4711], pole: [-0.393,0.0105,0.9195], roll: -0.6971, flex: -0.7156, radial: -0.4395, slant: 0.5159, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        heavy: [
          {arm: [0.221,0.1015,0.4411], pole: [0.2172,0.6644,0.7151], roll: -0.5427, flex: -0.2282, radial: -0.2816, slant: 0.3898, flare: 0.098, off: [-0.4219,0.0164,0.4595], poleL: [-0.3368,0.7034,0.626], spinL: -0.5055, flatL: 0, slantL: 0.3938, rollL: -0.8898, flexL: 0.0184, radialL: -0.3589, flareL: 0},
          {arm: [0.2527,0.14,0.4017], pole: [0.2012,0.7595,0.6187], roll: -0.5535, flex: -0.3287, radial: 0.0619, slant: -0.0045, flare: 0.0533, off: [-0.4286,0.0894,0.4561], poleL: [-0.2151,0.787,0.5783], spinL: 0.0912, flatL: 0, slantL: -0.032, rollL: -0.6002, flexL: -0.1182, radialL: -0.0963, flareL: 0},
          {arm: [0.2732,-0.0313,0.522], pole: [0.2866,0.2489,0.9252], roll: -0.7353, flex: -0.2876, radial: -0.5244, slant: 0.5635, flare: 0, off: [-0.3655,-0.0557,0.4526], poleL: [-0.4891,0.1191,0.864], spinL: -0.514, flatL: 0, slantL: 0.5167, rollL: -0.8583, flexL: -0.3987, radialL: -0.4423, flareL: 0},
          {arm: [0.2744,-0.0786,0.5269], pole: [0.497,0.167,0.8515], roll: -1.0088, flex: -0.5714, radial: -0.5243, slant: 0.5603, flare: 0, off: [-0.3565,-0.0697,0.4506], poleL: [-0.5639,-0.0351,0.8251], spinL: -0.697, flatL: 0, slantL: 0.5188, rollL: -0.9929, flexL: -0.547, radialL: -0.4709, flareL: 0},
          {arm: [0.2754,-0.0822,0.5197], pole: [0.5063,0.1288,0.8527], roll: -0.9941, flex: -0.5814, radial: -0.5245, slant: 0.5605, flare: 0, off: [-0.3567,-0.0723,0.444], poleL: [-0.5788,-0.057,0.8135], spinL: -0.6685, flatL: 0, slantL: 0.5126, rollL: -1.0182, flexL: -0.5712, radialL: -0.4662, flareL: 0},
        ],
        lunge: [
          {arm: [0.0043,-0.0645,0.3248], pole: [0.2148,-0.3433,0.9143], roll: -0.6725, flex: -0.074, radial: -0.4109, slant: 0.4457, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0113,-0.069,0.2631], pole: [0.1589,-0.444,0.8818], roll: -0.6997, flex: 0.0387, radial: -0.3696, slant: 0.4042, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.1162,-0.0089,0.5333], pole: [0.5283,-0.1111,0.8418], roll: -0.996, flex: -0.3082, radial: -0.3179, slant: 0.5587, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.19,-0.1126,0.6033], pole: [0.4234,0.2455,0.8721], roll: -1.1956, flex: -0.3762, radial: -0.5278, slant: 0.5708, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.1911,-0.1068,0.5892], pole: [0.4434,0.2579,0.8584], roll: -1.0609, flex: -0.4568, radial: -0.5255, slant: 0.5633, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        cast: [
          {arm: [-0.0171,-0.2185,0.4671], pole: [0.2079,0.4262,0.8804], roll: -0.7278, flex: 0.1791, radial: -0.3515, slant: 0.2933, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0542,-0.2714,0.423], pole: [0.174,0.4301,0.8858], roll: -0.9572, flex: 0.1287, radial: -0.2512, slant: 0.3875, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0512,-0.2579,0.4146], pole: [0.178,0.4336,0.8833], roll: -0.8651, flex: 0.0389, radial: -0.3505, slant: 0.2844, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
      },
    },
  },
  steady: {
    body: {
      ready: {arm: [-0.0656,-0.2681,0.2936], pole: [-0.5145,-0.5729,-0.6381], roll: -0.9639, flex: 0.1167, radial: -0.3492, slant: 0.3702, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
      guard: {arm: [-0.0629,-0.2031,0.3598], pole: [-0.8644,-0.3579,-0.3533], roll: -0.391, flex: 0.1993, radial: 0.0015, slant: 0.2325, flare: 0, off: [0.158,0.1549,0.499], poleL: [0.9495,-0.3137,-0.0084], spinL: 0, flatL: 0.3214, slantL: -0.0871, rollL: 1.0199, flexL: -0.3803, radialL: -0.2356, flareL: 0},
      stagger: [
        {arm: [-0.1903,-0.2759,0.1422], pole: [0.3695,-0.6143,-0.6972], roll: -0.9958, flex: -0.6311, radial: 0.1725, slant: 0.3871, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        {arm: [-0.2259,-0.3346,0.1814], pole: [0.3448,-0.6166,-0.7078], roll: -0.9867, flex: -0.6244, radial: -0.3672, slant: 0.418, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        {arm: [-0.0798,-0.3465,0.1928], pole: [-0.2954,-0.4116,-0.8621], roll: -0.9909, flex: -0.5673, radial: -0.4119, slant: 0.4544, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
      ],
      moves: {
        heavy: [
          {arm: [0.0352,0.1276,0.2893], pole: [-0.787,-0.5235,0.3265], roll: -1.003, flex: -0.505, radial: 0.0427, slant: 0.4469, flare: 0, off: [-0.0524,0.2897,0.333], poleL: [0.4333,-0.4676,0.7704], spinL: 4.7832, flatL: 0, slantL: 0.4189, rollL: -0.9985, flexL: -0.5778, radialL: -0.0963, flareL: 0},
          {arm: [0.0522,0.3666,0.2493], pole: [-0.7735,-0.2773,0.5699], roll: -1.0263, flex: 0.233, radial: 0.175, slant: 0.044, flare: 0, off: [-0.0043,0.5478,0.2819], poleL: [0.7086,0.1382,0.692], spinL: 4.9634, flatL: 0, slantL: 0.3534, rollL: -0.9704, flexL: -0.5611, radialL: -0.0272, flareL: 0},
          {arm: [0.1596,-0.1148,0.3689], pole: [-0.3099,-0.9376,-0.1576], roll: -0.9777, flex: -0.5336, radial: -0.3365, slant: 0.5556, flare: 0, off: [0.0614,0.0291,0.4368], poleL: [0.3535,-0.8678,-0.3492], spinL: 4.7885, flatL: 0, slantL: 0.5598, rollL: -1.0963, flexL: -0.6357, radialL: -0.4435, flareL: 0},
          {arm: [0.1632,-0.2855,0.2622], pole: [-0.2724,-0.7306,-0.6261], roll: -0.9802, flex: -0.5212, radial: -0.3717, slant: 0.5591, flare: 0, off: [0.0693,-0.1191,0.3659], poleL: [0.3391,-0.5681,-0.7498], spinL: 4.8063, flatL: 0, slantL: 0.5586, rollL: -1.083, flexL: -0.6231, radialL: -0.4588, flareL: 0},
          {arm: [0.1653,-0.2931,0.2372], pole: [-0.3487,-0.7005,-0.6226], roll: -0.9931, flex: -0.6369, radial: -0.4179, slant: 0.4902, flare: 0, off: [0.0717,-0.1299,0.3364], poleL: [0.3697,-0.4908,-0.7889], spinL: 4.9292, flatL: 0, slantL: 0.5444, rollL: -1.0688, flexL: -0.6101, radialL: -0.4515, flareL: 0},
        ],
        lunge: [
          {arm: [-0.1614,-0.1969,0.0877], pole: [-0.3379,-0.1377,-0.9311], roll: -0.9779, flex: 0.1573, radial: -0.3938, slant: 0.4407, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.181,-0.1747,0.055], pole: [-0.277,-0.0155,-0.9607], roll: -0.9655, flex: 0.2047, radial: -0.371, slant: 0.4077, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0347,-0.1701,0.2217], pole: [-0.635,-0.5618,-0.5303], roll: -1.0357, flex: -0.5292, radial: -0.4539, slant: 0.538, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.0075,-0.1652,0.4111], pole: [-0.4691,-0.8224,-0.322], roll: -1.0756, flex: -0.3143, radial: -0.4641, slant: 0.5602, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.0051,-0.151,0.4995], pole: [-0.4227,-0.8687,-0.2583], roll: -1.0106, flex: -0.0316, radial: -0.408, slant: 0.5523, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.0059,-0.1542,0.4986], pole: [-0.4633,-0.8482,-0.2568], roll: -0.9897, flex: -0.0584, radial: -0.4463, slant: 0.4882, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        riseA: [
          {arm: [-0.1288,-0.3559,0.1138], pole: [0.6693,-0.4348,-0.6025], roll: -1.0476, flex: -0.5692, radial: -0.008, slant: 0.4012, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.1939,-0.4209,0.1173], pole: [0.8731,-0.4527,-0.1811], roll: -1.0482, flex: -0.71, radial: 0.1782, slant: 0.3864, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.1052,-0.2626,0.3264], pole: [0.0031,-0.7786,-0.6275], roll: -1.0859, flex: 0.2589, radial: -0.3914, slant: 0.5399, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.2943,-0.1049,0.2087], pole: [-0.3077,-0.9505,-0.0436], roll: -1.1663, flex: 0.1715, radial: -0.5236, slant: 0.5615, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.3171,-0.0401,0.1318], pole: [-0.2097,-0.954,0.2143], roll: -1.0539, flex: 0.1266, radial: -0.5112, slant: 0.5592, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        cleaveB: [
          {arm: [0.2363,-0.0162,0.1011], pole: [-0.274,-0.8152,0.5102], roll: -0.2668, flex: -0.1632, radial: -0.4146, slant: 0.4859, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.2444,-0.0086,0.0384], pole: [-0.0886,-0.9308,0.3545], roll: 0.4364, flex: 0.1887, radial: -0.4073, slant: 0.4951, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.0307,-0.1274,0.3474], pole: [0.3125,-0.8826,-0.3512], roll: 0.9662, flex: 0.2262, radial: -0.4515, slant: 0.5599, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.1311,-0.2656,0.4369], pole: [0.8454,-0.5297,-0.0684], roll: 0.9879, flex: -0.3093, radial: -0.5284, slant: 0.5657, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.1811,-0.2996,0.3907], pole: [0.4713,-0.7917,-0.3886], roll: -0.1275, flex: -0.6598, radial: -0.481, slant: 0.5456, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        cast: [
          {arm: [-0.0974,-0.3576,0.043], pole: [-0.484,0.0267,-0.8747], roll: -0.555, flex: 0.2103, radial: 0.3143, slant: -0.1922, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0845,-0.3494,0.1004], pole: [-0.4477,-0.1452,-0.8823], roll: -0.7611, flex: 0.2213, radial: 0.2461, slant: -0.1051, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0863,-0.3463,0.1154], pole: [-0.468,-0.1723,-0.8668], roll: -0.7927, flex: 0.1958, radial: 0.2294, slant: -0.0799, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
      },
    },
    view: {
      ready: {arm: [0.0406,-0.0907,0.5239], pole: [0.4269,0.1184,0.8965], roll: -0.8354, flex: -0.0892, radial: -0.3635, slant: 0.3983, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
      guard: {arm: [0.0022,-0.1093,0.4853], pole: [0.5221,0.2544,0.8141], roll: -0.5123, flex: 0.2635, radial: 0.0034, slant: 0.3846, flare: 0.863, off: [-0.2977,-0.0256,0.5155], poleL: [-0.2194,0.5982,0.7707], spinL: 0, flatL: -0.0039, slantL: 0.3411, rollL: 0.3501, flexL: -0.569, radialL: 0.0277, flareL: 1},
      stagger: [
        {arm: [-0.0414,-0.1495,0.3398], pole: [0.0658,0.4075,0.9108], roll: -1.0143, flex: -0.5983, radial: 0.1239, slant: 0.4076, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        {arm: [-0.0449,-0.1825,0.3501], pole: [-0.2517,0.4178,0.873], roll: -1.0221, flex: -0.6106, radial: -0.3479, slant: 0.4158, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        {arm: [-0.0105,-0.1784,0.4278], pole: [0.1814,0.2434,0.9528], roll: -0.967, flex: -0.4014, radial: -0.4083, slant: 0.4411, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
      ],
      moves: {
        heavy: [
          {arm: [0.2142,0.1004,0.4362], pole: [0.2619,0.6212,0.7386], roll: -0.7541, flex: -0.2245, radial: -0.0156, slant: 0.3891, flare: 0.2392, off: [-0.4218,0.0182,0.4599], poleL: [-0.3371,0.7025,0.6268], spinL: -0.565, flatL: 0, slantL: 0.3939, rollL: -0.8868, flexL: 0.0184, radialL: -0.359, flareL: 0},
          {arm: [0.2508,0.1389,0.3973], pole: [0.2347,0.7901,0.5663], roll: -0.7606, flex: -0.335, radial: 0.1923, slant: -0.0195, flare: 0.1903, off: [-0.4337,0.0918,0.4571], poleL: [-0.2068,0.7728,0.6], spinL: 0.1382, flatL: 0, slantL: -0.0335, rollL: -0.5936, flexL: -0.1634, radialL: -0.0788, flareL: 0},
          {arm: [0.272,-0.0127,0.5244], pole: [0.2478,0.3481,0.9041], roll: -0.8091, flex: -0.2929, radial: -0.4493, slant: 0.561, flare: 0.0564, off: [-0.3676,-0.0423,0.4618], poleL: [-0.4919,0.1104,0.8636], spinL: -0.4482, flatL: 0, slantL: 0.5184, rollL: -0.8557, flexL: -0.421, radialL: -0.4429, flareL: 0},
          {arm: [0.2722,-0.0567,0.5321], pole: [0.4296,0.2534,0.8667], roll: -0.9848, flex: -0.5626, radial: -0.4837, slant: 0.5586, flare: 0, off: [-0.3582,-0.0592,0.458], poleL: [-0.5381,0.0112,0.8428], spinL: -0.6418, flatL: 0, slantL: 0.5587, rollL: -1.0119, flexL: -0.564, radialL: -0.496, flareL: 0},
          {arm: [0.2726,-0.0619,0.5249], pole: [0.4456,0.2051,0.8714], roll: -0.9828, flex: -0.5693, radial: -0.4757, slant: 0.5551, flare: 0, off: [-0.3586,-0.0625,0.4503], poleL: [-0.5472,-0.0216,0.8367], spinL: -0.6302, flatL: 0, slantL: 0.5543, rollL: -1.0389, flexL: -0.579, radialL: -0.4902, flareL: 0},
        ],
        lunge: [
          {arm: [-0.0064,-0.0586,0.3256], pole: [0.2797,-0.2197,0.9346], roll: -0.8428, flex: -0.1433, radial: -0.3672, slant: 0.4019, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0192,-0.0632,0.2617], pole: [0.1898,-0.305,0.9333], roll: -0.8343, flex: -0.011, radial: -0.3419, slant: 0.384, flare: 0.0166, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.1149,0.0011,0.5345], pole: [0.4929,-0.0482,0.8687], roll: -1.0154, flex: -0.3169, radial: -0.2278, slant: 0.5254, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.188,-0.0877,0.6051], pole: [0.2944,0.325,0.8987], roll: -1.1336, flex: -0.3503, radial: -0.5246, slant: 0.5676, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.1879,-0.0851,0.5923], pole: [0.3328,0.3261,0.8848], roll: -1.0437, flex: -0.4058, radial: -0.505, slant: 0.5611, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        riseA: [
          {arm: [0.0813,-0.0737,0.4386], pole: [-0.1075,0.3434,0.933], roll: -1.0428, flex: -0.6111, radial: -0.3501, slant: 0.4305, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.0877,-0.0824,0.4108], pole: [-0.4159,0.3398,0.8435], roll: -1.0804, flex: -0.6281, radial: -0.3757, slant: 0.4616, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.1994,-0.0717,0.5717], pole: [0.3656,0.3273,0.8714], roll: -1.2383, flex: -0.2882, radial: -0.3467, slant: 0.5591, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.3252,-0.0339,0.5381], pole: [0.5169,0.5276,0.6741], roll: -1.0174, flex: 0.1978, radial: -0.5238, slant: 0.5609, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.4129,0.0397,0.4711], pole: [0.3687,0.4442,0.8166], roll: -0.6939, flex: 0.2162, radial: 0.0071, slant: 0.4007, flare: 0.6739, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        cleaveB: [
          {arm: [0.3807,0.0001,0.4366], pole: [0.4304,0.5669,0.7024], roll: -0.645, flex: -0.0248, radial: -0.0593, slant: 0.3844, flare: 0.5898, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.4323,0.0306,0.3938], pole: [0.481,0.6502,0.5881], roll: -0.6099, flex: -0.1372, radial: -0.2867, slant: -0.0002, flare: 0.6336, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.2542,-0.0486,0.5423], pole: [0.3045,0.2752,0.9119], roll: -0.6395, flex: -0.3753, radial: -0.526, slant: 0.5639, flare: 0.4803, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.1099,-0.0836,0.5189], pole: [0.016,-0.0151,0.9998], roll: -0.7788, flex: -0.6617, radial: -0.4681, slant: 0.5504, flare: 0.1219, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.0322,-0.1053,0.4546], pole: [-0.1631,0.1368,0.9771], roll: -0.8432, flex: -0.6304, radial: -0.4906, slant: 0.5289, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        cast: [
          {arm: [-0.0318,-0.2003,0.469], pole: [0.2576,0.3986,0.8802], roll: -0.8478, flex: 0.1847, radial: -0.3494, slant: 0.0834, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0655,-0.2504,0.4138], pole: [0.2134,0.4161,0.8839], roll: -0.9899, flex: 0.0613, radial: -0.2478, slant: 0.1662, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0685,-0.2369,0.4154], pole: [0.2183,0.384,0.8971], roll: -0.9636, flex: 0.0621, radial: -0.3504, slant: 0.0296, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
      },
    },
  },
  heavy: {
    body: {
      ready: {arm: [0.0182,-0.2283,0.2936], pole: [-0.4002,-0.7353,-0.547], roll: -0.9993, flex: 0.2023, radial: -0.0713, slant: -0.0011, flare: 0, off: [0.0186,-0.1,0.2692], poleL: [0.9374,-0.3429,-0.061], spinL: -1.6, flatL: 0, slantL: 0.1, rollL: -0.4004, flexL: -0.2974, radialL: -0.0292, flareL: 0},
      guard: {arm: [-0.0924,-0.1884,0.32], pole: [-0.9095,-0.1854,-0.3719], roll: -0.2299, flex: 0.2169, radial: 0.1428, slant: 0.3848, flare: 0, off: [0.0958,0.0837,0.3446], poleL: [0.2322,-0.8113,-0.5366], spinL: -0.508, flatL: 0, slantL: 0.2715, rollL: -1.1038, flexL: -0.5807, radialL: 0.2453, flareL: 0},
      stagger: [
        {arm: [-0.0634,-0.2593,0.3671], pole: [-0.1204,-0.8009,-0.5865], roll: -0.9814, flex: -0.6147, radial: -0.0117, slant: 0.3928, flare: 0, off: [-0.0531,-0.0807,0.2577], poleL: [0.9229,-0.3822,0.0466], spinL: -0.6937, flatL: 0, slantL: 0.3473, rollL: -0.6572, flexL: -0.1159, radialL: -0.2696, flareL: 0},
        {arm: [-0.0738,-0.3067,0.4077], pole: [-0.0103,-0.7982,-0.6023], roll: -0.9861, flex: -0.6123, radial: -0.218, slant: 0.3945, flare: 0, off: [-0.0622,-0.0965,0.2564], poleL: [0.9587,-0.282,0.0379], spinL: -0.5693, flatL: 0, slantL: 0.4378, rollL: -0.8743, flexL: -0.1854, radialL: -0.3933, flareL: 0},
        {arm: [0.0309,-0.3047,0.3073], pole: [-0.1528,-0.7094,-0.688], roll: -0.9816, flex: -0.621, radial: -0.3613, slant: 0.4152, flare: 0, off: [-0.018,-0.1028,0.2363], poleL: [0.9234,-0.2865,-0.2553], spinL: -0.97, flatL: 0, slantL: 0.3577, rollL: -0.9429, flexL: -0.3771, radialL: -0.3232, flareL: 0},
      ],
      moves: {
        sweepA: [
          {arm: [-0.0693,-0.2566,0.2179], pole: [0.2955,-0.6635,-0.6874], roll: -1.1261, flex: 0.1755, radial: 0.1894, slant: -0.0232, flare: 0, off: [-0.0735,-0.0021,0.2877], poleL: [0.843,-0.2807,0.4589], spinL: -1.5547, flatL: 0, slantL: 0.4593, rollL: -0.2936, flexL: -0.0108, radialL: -0.3714, flareL: 0},
          {arm: [-0.1293,-0.2369,0.1932], pole: [0.4417,-0.6994,-0.5619], roll: -1.1007, flex: 0.2092, radial: 0.2073, slant: -0.0484, flare: 0, off: [-0.1535,0.02,0.262], poleL: [0.7527,-0.3192,0.5758], spinL: -1.6521, flatL: 0, slantL: 0.4647, rollL: -0.1925, flexL: 0.1759, radialL: -0.4025, flareL: 0},
          {arm: [0.128,-0.284,0.2852], pole: [-0.2444,-0.7398,-0.6269], roll: -1.0321, flex: 0.126, radial: -0.3539, slant: 0.5137, flare: 0, off: [0.0596,-0.0924,0.253], poleL: [0.614,-0.4775,-0.6285], spinL: -1.9235, flatL: 0, slantL: 0.1136, rollL: -0.9473, flexL: -0.1729, radialL: -0.3503, flareL: 0},
          {arm: [0.2446,-0.2683,0.1658], pole: [-0.6911,-0.7109,-0.1303], roll: -1.079, flex: 0.0165, radial: -0.5249, slant: 0.5608, flare: 0, off: [0.1315,-0.1297,0.2054], poleL: [0.294,-0.5717,-0.766], spinL: -2.2063, flatL: 0, slantL: -0.1507, rollL: -1.2685, flexL: 0.1944, radialL: -0.0931, flareL: 0},
          {arm: [0.2716,-0.2304,0.1429], pole: [-0.6245,-0.7781,-0.0674], roll: -1.0584, flex: 0.1906, radial: -0.5238, slant: 0.5593, flare: 0, off: [0.1601,-0.11,0.1952], poleL: [0.2509,-0.62,-0.7434], spinL: -2.3356, flatL: 0, slantL: -0.0957, rollL: -1.1274, flexL: 0.1746, radialL: 0.0449, flareL: 0},
        ],
        sweepB: [
          {arm: [0.1578,-0.1404,0.1409], pole: [-0.6974,-0.7133,0.07], roll: -0.1051, flex: -0.3614, radial: -0.3576, slant: 0.3908, flare: 0, off: [0.0698,-0.1165,0.2771], poleL: [0.4724,-0.6832,-0.5568], spinL: -1.099, flatL: 0, slantL: -0.234, rollL: -0.6151, flexL: 0.0706, radialL: 0.3436, flareL: 0},
          {arm: [0.1547,-0.1299,0.0635], pole: [-0.6625,-0.7432,0.0935], roll: 0.5753, flex: -0.5598, radial: -0.3492, slant: 0.3896, flare: 0, off: [0.1097,-0.0897,0.2966], poleL: [0.3202,-0.7538,-0.5738], spinL: -0.5921, flatL: 0, slantL: -0.3023, rollL: -0.4318, flexL: -0.0107, radialL: 0.3928, flareL: 0},
          {arm: [0.1152,-0.2225,0.3043], pole: [0.0391,-0.7995,-0.5994], roll: 0.2315, flex: -0.2537, radial: -0.5298, slant: 0.5693, flare: 0, off: [-0.0144,-0.1442,0.2505], poleL: [0.7517,-0.4518,-0.4805], spinL: -0.7005, flatL: 0, slantL: 0.3325, rollL: -0.8849, flexL: -0.111, radialL: 0.1813, flareL: 0},
          {arm: [-0.0394,-0.1797,0.428], pole: [0.2245,-0.9057,-0.3596], roll: -0.698, flex: -0.57, radial: -0.4138, slant: 0.4555, flare: 0, off: [-0.0505,0.0073,0.3238], poleL: [0.9501,-0.2984,-0.0911], spinL: -1.0984, flatL: 0, slantL: 0.5496, rollL: -0.9994, flexL: -0.3533, radialL: -0.3959, flareL: 0},
          {arm: [-0.1004,-0.1729,0.4111], pole: [0.151,-0.9239,-0.3516], roll: -0.9494, flex: -0.5679, radial: -0.2728, slant: 0.3847, flare: 0, off: [-0.0798,0.0356,0.3079], poleL: [0.9755,-0.1924,0.107], spinL: -1.0036, flatL: 0, slantL: 0.5339, rollL: -0.7864, flexL: -0.3653, radialL: -0.4092, flareL: 0},
        ],
        heavy: [
          {arm: [0.049,0.1097,0.2764], pole: [-0.7481,-0.5605,0.3552], roll: -0.9928, flex: -0.5603, radial: -0.0875, slant: 0.433, flare: 0, off: [-0.0193,0.1714,0.3323], poleL: [0.5884,-0.6755,0.4445], spinL: -1.2849, flatL: 0, slantL: 0.4102, rollL: -0.4982, flexL: -0.4452, radialL: -0.0871, flareL: 0},
          {arm: [0.0806,0.3411,0.2701], pole: [-0.809,-0.2354,0.5386], roll: -0.9922, flex: 0.2169, radial: 0.16, slant: 0.1123, flare: 0, off: [0.0228,0.4557,0.379], poleL: [0.6846,-0.248,0.6854], spinL: -1.1724, flatL: 0, slantL: 0.2474, rollL: -0.5663, flexL: -0.5246, radialL: 0.0056, flareL: 0},
          {arm: [0.1698,-0.1474,0.3595], pole: [-0.3339,-0.917,-0.2183], roll: -1.029, flex: -0.4975, radial: -0.4074, slant: 0.5598, flare: 0, off: [0.0756,-0.0163,0.3243], poleL: [0.5711,-0.6387,-0.5157], spinL: -1.3869, flatL: 0, slantL: 0.4752, rollL: -0.9428, flexL: -0.6056, radialL: -0.3054, flareL: 0},
          {arm: [0.1829,-0.2922,0.24], pole: [-0.2104,-0.6958,-0.6868], roll: -1.0415, flex: -0.5237, radial: -0.4492, slant: 0.5608, flare: 0, off: [0.0932,-0.0911,0.2636], poleL: [0.5365,-0.3009,-0.7884], spinL: -1.5264, flatL: 0, slantL: 0.4865, rollL: -1.0354, flexL: -0.615, radialL: -0.3865, flareL: 0},
          {arm: [0.1828,-0.2926,0.2238], pole: [-0.2805,-0.6876,-0.6697], roll: -1.027, flex: -0.6359, radial: -0.4596, slant: 0.5392, flare: 0, off: [0.0949,-0.0904,0.2459], poleL: [0.5775,-0.2542,-0.7758], spinL: -1.3706, flatL: 0, slantL: 0.4748, rollL: -1.0231, flexL: -0.6132, radialL: -0.3646, flareL: 0},
        ],
        lunge: [
          {arm: [-0.0711,-0.076,0.1833], pole: [-0.4573,-0.7448,-0.486], roll: -0.9908, flex: -0.449, radial: 0.1848, slant: 0.0939, flare: 0, off: [-0.1056,0.0578,0.2643], poleL: [0.6706,-0.5797,0.4628], spinL: -1.7062, flatL: 0, slantL: 0.4095, rollL: -0.2584, flexL: 0.0066, radialL: -0.1961, flareL: 0},
          {arm: [-0.0908,-0.0155,0.1811], pole: [-0.3539,-0.9001,-0.2543], roll: -0.9836, flex: -0.5604, radial: 0.2264, slant: -0.0453, flare: 0, off: [-0.1267,0.2395,0.2774], poleL: [0.2067,-0.1152,0.9716], spinL: -1.4337, flatL: 0, slantL: 0.5634, rollL: -0.9026, flexL: -0.3176, radialL: -0.5242, flareL: 0},
          {arm: [0.1229,-0.1959,0.2914], pole: [-0.4106,-0.8275,-0.383], roll: -1.0214, flex: -0.385, radial: -0.3858, slant: 0.559, flare: 0, off: [0.0513,-0.0456,0.2844], poleL: [0.5994,-0.6443,-0.475], spinL: -1.4513, flatL: 0, slantL: 0.2369, rollL: -0.9882, flexL: -0.5639, radialL: -0.3007, flareL: 0},
          {arm: [0.1782,-0.2637,0.2006], pole: [-0.3411,-0.7041,-0.6228], roll: -1.0785, flex: -0.4669, radial: -0.4739, slant: 0.5615, flare: 0, off: [0.1291,-0.0535,0.2362], poleL: [0.4042,-0.5236,-0.75], spinL: -1.7808, flatL: 0, slantL: 0.3424, rollL: -1.2233, flexL: -0.6036, radialL: -0.3884, flareL: 0},
          {arm: [0.1872,-0.2502,0.1714], pole: [-0.3729,-0.6979,-0.6115], roll: -1.0668, flex: -0.5619, radial: -0.4749, slant: 0.5537, flare: 0, off: [0.15,-0.0417,0.2146], poleL: [0.3746,-0.5025,-0.7792], spinL: -1.8511, flatL: 0, slantL: 0.2694, rollL: -1.3125, flexL: -0.5723, radialL: -0.4478, flareL: 0},
        ],
        cast: [
          {arm: [-0.0711,-0.076,0.1833], pole: [-0.4573,-0.7448,-0.486], roll: -0.9908, flex: -0.449, radial: 0.1848, slant: 0.0939, flare: 0, off: [-0.1056,0.0578,0.2643], poleL: [0.6706,-0.5797,0.4628], spinL: -1.7062, flatL: 0, slantL: 0.4095, rollL: -0.2584, flexL: 0.0066, radialL: -0.1961, flareL: 0},
          {arm: [-0.0908,-0.0155,0.1811], pole: [-0.3539,-0.9001,-0.2543], roll: -0.9836, flex: -0.5604, radial: 0.2264, slant: -0.0453, flare: 0, off: [-0.1267,0.2395,0.2774], poleL: [0.2067,-0.1152,0.9716], spinL: -1.4337, flatL: 0, slantL: 0.5634, rollL: -0.9026, flexL: -0.3176, radialL: -0.5242, flareL: 0},
          {arm: [0.1229,-0.1959,0.2914], pole: [-0.4106,-0.8275,-0.383], roll: -1.0214, flex: -0.385, radial: -0.3858, slant: 0.559, flare: 0, off: [0.0513,-0.0456,0.2844], poleL: [0.5994,-0.6443,-0.475], spinL: -1.4513, flatL: 0, slantL: 0.2369, rollL: -0.9882, flexL: -0.5639, radialL: -0.3007, flareL: 0},
          {arm: [0.1782,-0.2637,0.2006], pole: [-0.3411,-0.7041,-0.6228], roll: -1.0785, flex: -0.4669, radial: -0.4739, slant: 0.5615, flare: 0, off: [0.1291,-0.0535,0.2362], poleL: [0.4042,-0.5236,-0.75], spinL: -1.7808, flatL: 0, slantL: 0.3424, rollL: -1.2233, flexL: -0.6036, radialL: -0.3884, flareL: 0},
          {arm: [0.1872,-0.2502,0.1714], pole: [-0.3729,-0.6979,-0.6115], roll: -1.0668, flex: -0.5619, radial: -0.4749, slant: 0.5537, flare: 0, off: [0.15,-0.0417,0.2146], poleL: [0.3746,-0.5025,-0.7792], spinL: -1.8511, flatL: 0, slantL: 0.2694, rollL: -1.3125, flexL: -0.5723, radialL: -0.4478, flareL: 0},
        ],
      },
    },
    view: {
      ready: {arm: [0.1352,-0.2299,0.5148], pole: [0.2394,0.5271,0.8154], roll: -0.6884, flex: -0.4776, radial: -0.3525, slant: 0.387, flare: 0.0001, off: [-0.4921,-0.3766,0.4821], poleL: [-0.4734,0.3278,0.8176], spinL: -0.5445, flatL: 0, slantL: 0.4058, rollL: -0.6775, flexL: 0.1757, radialL: -0.3717, flareL: 0},
      guard: {arm: [0.0453,-0.147,0.5394], pole: [0.4406,0.2607,0.859], roll: -0.2839, flex: 0.2781, radial: -0.0544, slant: 0.3959, flare: 0.9533, off: [-0.306,-0.17,0.6547], poleL: [-0.6761,0.604,0.422], spinL: -1.2407, flatL: 0, slantL: -0.073, rollL: -1.1822, flexL: 0.1748, radialL: 0.2269, flareL: 0},
      stagger: [
        {arm: [0.0361,-0.1708,0.4392], pole: [-0.1487,0.4614,0.8746], roll: -1.0158, flex: -0.6125, radial: -0.3589, slant: 0.4332, flare: 0, off: [-0.5494,-0.2422,0.4376], poleL: [-0.6399,0.2126,0.7385], spinL: -0.3447, flatL: 0, slantL: 0.5457, rollL: -0.2999, flexL: 0.2772, radialL: -0.467, flareL: 0},
        {arm: [0.0499,-0.2091,0.4403], pole: [-0.246,0.2996,0.9218], roll: -1.0664, flex: -0.6076, radial: -0.4018, slant: 0.4707, flare: 0, off: [-0.5404,-0.24,0.4084], poleL: [-0.5899,0.0668,0.8047], spinL: -0.0478, flatL: 0, slantL: 0.5585, rollL: -0.0711, flexL: 0.2569, radialL: -0.4887, flareL: 0},
        {arm: [0.0943,-0.2046,0.4898], pole: [0.1221,0.2674,0.9558], roll: -0.9832, flex: -0.5758, radial: -0.4216, slant: 0.4632, flare: 0, off: [-0.5136,-0.2587,0.3926], poleL: [-0.4999,-0.0037,0.8661], spinL: -0.2974, flatL: 0, slantL: 0.5376, rollL: -0.4694, flexL: 0.0387, radialL: -0.4876, flareL: 0},
      ],
      moves: {
        sweepA: [
          {arm: [0.0977,-0.1362,0.4672], pole: [-0.202,0.4959,0.8445], roll: -1.0767, flex: -0.6472, radial: -0.2377, slant: 0.4505, flare: 0, off: [-0.4958,-0.1906,0.4836], poleL: [-0.6249,0.2523,0.7388], spinL: -0.119, flatL: 0, slantL: 0.4925, rollL: -0.0134, flexL: 0.3245, radialL: -0.4042, flareL: 0},
          {arm: [0.0138,-0.1806,0.4539], pole: [0.497,0.7131,0.4945], roll: -1.1115, flex: -0.5687, radial: 0.3002, slant: -0.0678, flare: 0, off: [-0.528,-0.1826,0.5006], poleL: [-0.5591,0.4722,0.6815], spinL: -0.5422, flatL: 0, slantL: 0.3856, rollL: 0.5088, flexL: 0.2595, radialL: -0.0404, flareL: 0},
          {arm: [0.2483,-0.1317,0.6098], pole: [0.5212,0.256,0.8141], roll: -1.2493, flex: -0.3561, radial: -0.3752, slant: 0.56, flare: 0, off: [-0.4674,-0.1246,0.4111], poleL: [-0.3239,-0.1174,0.9388], spinL: -0.2664, flatL: 0, slantL: 0.5609, rollL: -0.3585, flexL: -0.5778, radialL: -0.5242, flareL: 0},
          {arm: [0.4003,-0.2035,0.6253], pole: [0.8248,0.4994,0.2653], roll: -1.3615, flex: -0.3238, radial: -0.4937, slant: 0.5649, flare: 0, off: [-0.4479,-0.1979,0.3889], poleL: [-0.1527,0.0277,0.9879], spinL: -1.3898, flatL: 0, slantL: 0.469, rollL: -1.1456, flexL: -0.7692, radialL: -0.1518, flareL: 0},
          {arm: [0.4659,-0.0632,0.547], pole: [0.6192,0.4996,0.6058], roll: -0.82, flex: 0.248, radial: -0.3873, slant: 0.4393, flare: 0.7558, off: [-0.3228,-0.2785,0.5252], poleL: [-0.6835,0.415,0.6004], spinL: -1.0426, flatL: 0, slantL: -0.0904, rollL: -1.1003, flexL: -0.1601, radialL: 0.1884, flareL: 0},
        ],
        sweepB: [
          {arm: [0.4143,-0.0831,0.5027], pole: [0.4898,0.5723,0.6577], roll: -0.4047, flex: 0.2068, radial: -0.3367, slant: 0.392, flare: 0.7867, off: [-0.4284,-0.2887,0.573], poleL: [-0.7071,0.6057,0.3649], spinL: -1.1122, flatL: 0, slantL: -0.1027, rollL: -0.9735, flexL: 0.1847, radialL: 0.2103, flareL: 0},
          {arm: [0.4313,-0.0829,0.4713], pole: [0.5305,0.6029,0.5959], roll: -0.374, flex: 0.104, radial: -0.0275, slant: 0.3844, flare: 0.783, off: [-0.3976,-0.2556,0.596], poleL: [-0.5666,0.6781,0.4682], spinL: -0.9149, flatL: 0, slantL: -0.1, rollL: -0.9865, flexL: 0.1792, radialL: 0.2668, flareL: 0},
          {arm: [0.2755,-0.1033,0.5623], pole: [0.2807,0.055,0.9582], roll: -0.5088, flex: -0.3975, radial: -0.5298, slant: 0.5693, flare: 0.3638, off: [-0.4557,-0.3119,0.4874], poleL: [-0.8227,0.5485,-0.1495], spinL: -1.73, flatL: 0, slantL: 0.107, rollL: -1.03, flexL: 0.1147, radialL: 0.1766, flareL: 0},
          {arm: [0.1486,-0.0986,0.5388], pole: [-0.4146,0.0434,0.9089], roll: -0.5651, flex: -0.5292, radial: -0.5242, slant: 0.5636, flare: 0.2004, off: [-0.4581,-0.185,0.5106], poleL: [-0.78,-0.0883,0.6195], spinL: -0.1981, flatL: 0, slantL: 0.5614, rollL: -0.7916, flexL: 0.1929, radialL: -0.525, flareL: 0},
          {arm: [0.0908,-0.0864,0.4956], pole: [-0.471,0.1682,0.8659], roll: -0.7232, flex: -0.6991, radial: -0.3872, slant: 0.4593, flare: 0, off: [-0.5124,-0.1627,0.5268], poleL: [-0.748,0.0876,0.6579], spinL: 0.0107, flatL: 0, slantL: 0.5599, rollL: -0.2652, flexL: 0.4117, radialL: -0.4897, flareL: 0},
        ],
        heavy: [
          {arm: [0.2375,0.0863,0.4695], pole: [0.197,0.7126,0.6733], roll: -0.6619, flex: -0.1934, radial: -0.3203, slant: 0.3932, flare: 0.0772, off: [-0.4233,-0.0816,0.4771], poleL: [-0.4264,0.5189,0.7409], spinL: -0.5523, flatL: 0, slantL: 0.2169, rollL: -0.7185, flexL: 0.124, radialL: -0.3522, flareL: 0},
          {arm: [0.2723,0.1337,0.4205], pole: [0.1648,0.7735,0.6121], roll: -0.6586, flex: -0.264, radial: 0.1017, slant: -0.0078, flare: 0.0779, off: [-0.4453,0.0148,0.5514], poleL: [-0.2085,0.7549,0.6218], spinL: 0.2267, flatL: 0, slantL: -0.0385, rollL: -0.5337, flexL: -0.1474, radialL: -0.0317, flareL: 0},
          {arm: [0.2782,-0.0572,0.569], pole: [0.3078,0.3029,0.9019], roll: -0.8881, flex: -0.3052, radial: -0.5148, slant: 0.5624, flare: 0, off: [-0.3915,-0.1159,0.4016], poleL: [-0.4471,0.0645,0.8922], spinL: -0.4503, flatL: 0, slantL: 0.5255, rollL: -0.7686, flexL: -0.3629, radialL: -0.4465, flareL: 0},
          {arm: [0.2873,-0.0965,0.5654], pole: [0.4737,0.1926,0.8593], roll: -1.0441, flex: -0.5807, radial: -0.5242, slant: 0.5604, flare: 0, off: [-0.3745,-0.1012,0.3893], poleL: [-0.5509,-0.091,0.8296], spinL: -0.5856, flatL: 0, slantL: 0.513, rollL: -0.9695, flexL: -0.4953, radialL: -0.4755, flareL: 0},
          {arm: [0.2883,-0.0999,0.5586], pole: [0.4846,0.157,0.8606], roll: -1.0282, flex: -0.5922, radial: -0.5246, slant: 0.5607, flare: 0, off: [-0.3752,-0.1037,0.3801], poleL: [-0.4908,-0.1154,0.8636], spinL: -0.5684, flatL: 0, slantL: 0.5451, rollL: -0.9719, flexL: -0.4232, radialL: -0.4857, flareL: 0},
        ],
        lunge: [
          {arm: [0.0731,-0.0105,0.4858], pole: [0.2622,0.6535,0.71], roll: -0.8398, flex: -0.4144, radial: -0.1001, slant: 0.3881, flare: 0, off: [-0.5272,-0.1377,0.5112], poleL: [-0.5715,0.5277,0.6284], spinL: -0.8073, flatL: 0, slantL: 0.4105, rollL: -0.47, flexL: 0.2208, radialL: -0.3662, flareL: 0},
          {arm: [0.0579,0.0197,0.4624], pole: [0.2258,0.7484,0.6236], roll: -0.893, flex: -0.2259, radial: 0.1752, slant: 0.151, flare: 0, off: [-0.5375,-0.0662,0.5683], poleL: [-0.5433,0.689,0.4797], spinL: -0.6664, flatL: 0, slantL: 0.3169, rollL: 0.0056, flexL: 0.2534, radialL: -0.1137, flareL: 0},
          {arm: [0.2561,-0.0949,0.5938], pole: [0.413,0.2852,0.865], roll: -1.0505, flex: -0.3338, radial: -0.457, slant: 0.5613, flare: 0, off: [-0.4457,-0.1218,0.4062], poleL: [-0.3112,-0.0467,0.9492], spinL: -0.1948, flatL: 0, slantL: 0.5587, rollL: -0.4354, flexL: -0.4526, radialL: -0.4785, flareL: 0},
          {arm: [0.3156,-0.1656,0.5903], pole: [0.6825,0.1682,0.7112], roll: -1.0634, flex: -0.5607, radial: -0.4929, slant: 0.5587, flare: 0, off: [-0.4121,-0.147,0.3853], poleL: [-0.3207,-0.2049,0.9247], spinL: -0.3805, flatL: 0, slantL: 0.5265, rollL: -0.8265, flexL: -0.5975, radialL: -0.4743, flareL: 0},
          {arm: [0.3244,-0.1683,0.5808], pole: [0.7221,0.1666,0.6715], roll: -1.0565, flex: -0.5586, radial: -0.4865, slant: 0.5566, flare: 0, off: [-0.4021,-0.1568,0.3689], poleL: [-0.3082,-0.1264,0.9429], spinL: -0.567, flatL: 0, slantL: 0.5349, rollL: -0.9712, flexL: -0.5758, radialL: -0.4591, flareL: 0},
        ],
        cast: [
          {arm: [0.0731,-0.0105,0.4858], pole: [0.2622,0.6535,0.71], roll: -0.8398, flex: -0.4144, radial: -0.1001, slant: 0.3881, flare: 0, off: [-0.5272,-0.1377,0.5112], poleL: [-0.5715,0.5277,0.6284], spinL: -0.8073, flatL: 0, slantL: 0.4105, rollL: -0.47, flexL: 0.2208, radialL: -0.3662, flareL: 0},
          {arm: [0.0579,0.0197,0.4624], pole: [0.2258,0.7484,0.6236], roll: -0.893, flex: -0.2259, radial: 0.1752, slant: 0.151, flare: 0, off: [-0.5375,-0.0662,0.5683], poleL: [-0.5433,0.689,0.4797], spinL: -0.6664, flatL: 0, slantL: 0.3169, rollL: 0.0056, flexL: 0.2534, radialL: -0.1137, flareL: 0},
          {arm: [0.2561,-0.0949,0.5938], pole: [0.413,0.2852,0.865], roll: -1.0505, flex: -0.3338, radial: -0.457, slant: 0.5613, flare: 0, off: [-0.4457,-0.1218,0.4062], poleL: [-0.3112,-0.0467,0.9492], spinL: -0.1948, flatL: 0, slantL: 0.5587, rollL: -0.4354, flexL: -0.4526, radialL: -0.4785, flareL: 0},
          {arm: [0.3156,-0.1656,0.5903], pole: [0.6825,0.1682,0.7112], roll: -1.0634, flex: -0.5607, radial: -0.4929, slant: 0.5587, flare: 0, off: [-0.4121,-0.147,0.3853], poleL: [-0.3207,-0.2049,0.9247], spinL: -0.3805, flatL: 0, slantL: 0.5265, rollL: -0.8265, flexL: -0.5975, radialL: -0.4743, flareL: 0},
          {arm: [0.3244,-0.1683,0.5808], pole: [0.7221,0.1666,0.6715], roll: -1.0565, flex: -0.5586, radial: -0.4865, slant: 0.5566, flare: 0, off: [-0.4021,-0.1568,0.3689], poleL: [-0.3082,-0.1264,0.9429], spinL: -0.567, flatL: 0, slantL: 0.5349, rollL: -0.9712, flexL: -0.5758, radialL: -0.4591, flareL: 0},
        ],
      },
    },
  },
};
