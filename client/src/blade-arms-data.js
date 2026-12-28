// Written by tools/blade-solve.mjs: do not edit. The joints of the arm for every pose of blade-moves-data.js (arm-pose.js says what the angles are; radians, metres).

/** The poses this was worked out from (blade-pose.js poseHash). */
export const SOLVED_FROM = '90c9119b';

/** The arms the poses were solved for, in rig axes from the chest, how the weapons lie in the hand, and the eye's shoulders. */
export const ARM_RIG = {size: 1.06, rest: {yaw: -0.22, lean: 0.3}, hands: {r: {a: 0.2675, b: 0.2722, up: [-0.6614,-0.75,-0.0007], lo: [-0.5036,-0.4819,0.717], hinge: [-0.7475,0.6592,-0.0819], along: [-0.4241,-0.4786,0.7688], palm: [0.7527,-0.6583,0.0055], center: [-0.0158,-0.0649,0.0714], shoulder: [-0.2293,0.2483,0.0456]}, l: {a: 0.2675, b: 0.2722, up: [0.6614,-0.75,-0.0007], lo: [0.5036,-0.4819,0.717], hinge: [-0.7475,-0.6592,0.0819], along: [0.4241,-0.4786,0.7688], palm: [-0.7527,-0.6583,0.0055], center: [0.0158,-0.0649,0.0714], shoulder: [0.2293,0.2483,0.0456]}}, holds: {light: {p: [0.012,0,0.002], along: [0,-1,-0.3], palm: [-1,0,0], seat: [0.009,0], fit: {nominal: {at: [0.03329,0.0909,0.02312], q: [0.31926,0.88858,-0.3062,0.12143], joints: []}}}, steady: {p: [0.012,0,0.002], along: [0,-1,-0.3], palm: [-1,0,0], seat: [0.009,0.018], fit: {nominal: {at: [0.03526,0.09969,0.02344], q: [0.3517,0.90611,-0.20701,0.11141], joints: []}}}, heavy: {p: [0.014,0,0], along: [0,-1,-0.3], palm: [-1,0,0], seat: [0.009,0], fit: {nominal: {at: [0.051,0.08757,0.01933], q: [0.37423,0.87074,-0.30449,0.0951], joints: []}}}}, view: {light: {size: 0.9, shoulder: [-0.3778,-0.1333,-0.0222]}, steady: {size: 0.9, shoulder: [-0.3778,-0.1333,-0.0222]}, heavy: {size: 0.85, shoulder: [-0.4,-0.1412,-0.0235]}}};

export const ARM_KEYS = {
  light: {
    body: {
      ready: {arm: [-0.0128,-0.3308,0.2622], pole: [-0.6437,-0.4598,-0.6117], roll: -0.5174, flex: 0.176, radial: -0.1953, slant: 0, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
      guard: {arm: [-0.0383,-0.1986,0.3139], pole: [-0.8287,-0.4217,-0.3679], roll: -0.1975, flex: 0.1949, radial: -0.1264, slant: 0.3869, flare: 0, off: [0.2039,0.1915,0.4362], poleL: [0.8783,-0.4594,-0.1324], spinL: 0, flatL: 0.5272, slantL: -0.2478, rollL: 1.0187, flexL: -0.2238, radialL: 0.0995, flareL: 0},
      stagger: [
        {arm: [-0.1948,-0.2788,0.155], pole: [0.361,-0.633,-0.6848], roll: -0.9733, flex: -0.6315, radial: -0.015, slant: 0.3949, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        {arm: [-0.2149,-0.3512,0.1966], pole: [0.3121,-0.6024,-0.7346], roll: -1.0072, flex: -0.6165, radial: -0.4177, slant: 0.4734, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        {arm: [-0.0637,-0.3647,0.1909], pole: [-0.3461,-0.3869,-0.8547], roll: -0.9897, flex: -0.5702, radial: -0.4605, slant: 0.5147, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
      ],
      moves: {
        cutA: [
          {arm: [-0.1628,0.0125,0.1313], pole: [-0.2655,-0.9338,-0.2399], roll: -1.0078, flex: -0.5773, radial: -0.1416, slant: 0.4192, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.2057,0.0505,0.1076], pole: [-0.1866,-0.9771,0.1021], roll: -1.0257, flex: -0.5783, radial: -0.2754, slant: 0.4083, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.122,-0.198,0.2548], pole: [-0.465,-0.793,-0.3935], roll: -1.0366, flex: -0.3193, radial: -0.354, slant: 0.5376, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.2183,-0.282,0.1731], pole: [-0.7616,-0.6423,-0.086], roll: -1.0351, flex: -0.0647, radial: -0.5231, slant: 0.5592, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.2835,-0.3357,0.1223], pole: [-0.7749,-0.6278,0.0732], roll: -0.9908, flex: 0.1605, radial: -0.5252, slant: 0.5608, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        cutB: [
          {arm: [0.2669,-0.0784,0.0808], pole: [-0.3389,-0.9106,0.2366], roll: 0.4906, flex: 0.1905, radial: -0.423, slant: 0.5309, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.273,-0.0681,0.0359], pole: [-0.2685,-0.9089,0.319], roll: 0.9047, flex: 0.1941, radial: -0.4039, slant: 0.5494, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0599,-0.1554,0.306], pole: [0.068,-0.8948,-0.4412], roll: 1.0791, flex: 0.3064, radial: -0.4258, slant: 0.5604, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.2169,-0.1815,0.4396], pole: [0.6406,-0.7679,-0.001], roll: 0.9934, flex: -0.1811, radial: -0.5263, slant: 0.5615, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.2419,-0.2076,0.4174], pole: [0.3581,-0.902,-0.2411], roll: 0.1068, flex: -0.5784, radial: -0.5253, slant: 0.56, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        heavy: [
          {arm: [0.0463,0.1176,0.2916], pole: [-0.7992,-0.5027,0.3296], roll: -0.9764, flex: -0.5191, radial: -0.1011, slant: 0.4687, flare: 0, off: [-0.0531,0.2775,0.3308], poleL: [0.4555,-0.4438,0.7717], spinL: 4.7204, flatL: 0, slantL: 0.4157, rollL: -0.9951, flexL: -0.5764, radialL: -0.0479, flareL: 0},
          {arm: [0.0598,0.3669,0.2602], pole: [-0.8262,-0.2301,0.5143], roll: -1.0113, flex: 0.2455, radial: 0.151, slant: 0.1344, flare: 0, off: [-0.0107,0.5471,0.2859], poleL: [0.7127,0.1493,0.6854], spinL: 4.8941, flatL: 0, slantL: 0.383, rollL: -0.9696, flexL: -0.5611, radialL: 0.0176, flareL: 0},
          {arm: [0.1801,-0.1241,0.3756], pole: [-0.3618,-0.9229,-0.1314], roll: -1.0296, flex: -0.5295, radial: -0.4291, slant: 0.5604, flare: 0, off: [0.0694,0.0243,0.4394], poleL: [0.3957,-0.8524,-0.3419], spinL: 4.793, flatL: 0, slantL: 0.5599, rollL: -1.0975, flexL: -0.6351, radialL: -0.4434, flareL: 0},
          {arm: [0.1842,-0.2962,0.2634], pole: [-0.3297,-0.7335,-0.5944], roll: -1.0356, flex: -0.5197, radial: -0.465, slant: 0.5611, flare: 0, off: [0.0775,-0.1246,0.3659], poleL: [0.3798,-0.5594,-0.7368], spinL: 4.811, flatL: 0, slantL: 0.5586, rollL: -1.0829, flexL: -0.6219, radialL: -0.4607, flareL: 0},
          {arm: [0.1867,-0.3038,0.23], pole: [-0.3854,-0.6958,-0.6062], roll: -0.9953, flex: -0.634, radial: -0.4689, slant: 0.5491, flare: 0, off: [0.0786,-0.1346,0.3343], poleL: [0.4156,-0.4823,-0.7712], spinL: 4.9552, flatL: 0, slantL: 0.5399, rollL: -1.0662, flexL: -0.6078, radialL: -0.4499, flareL: 0},
        ],
        lunge: [
          {arm: [-0.1468,-0.2071,0.0843], pole: [-0.4711,-0.025,-0.8818], roll: -0.9366, flex: 0.0432, radial: -0.4083, slant: 0.4645, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.1762,-0.1903,0.0509], pole: [-0.3719,0.0975,-0.9231], roll: -0.9643, flex: 0.1902, radial: -0.3875, slant: 0.4367, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0242,-0.1869,0.2196], pole: [-0.7101,-0.4955,-0.5003], roll: -1.0625, flex: -0.5664, radial: -0.4983, slant: 0.5592, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.0253,-0.1819,0.4178], pole: [-0.5878,-0.7542,-0.2927], roll: -1.1376, flex: -0.3171, radial: -0.5255, slant: 0.5637, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.0219,-0.1595,0.4985], pole: [-0.5234,-0.818,-0.2386], roll: -1.0292, flex: -0.0351, radial: -0.5236, slant: 0.561, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.0233,-0.1675,0.4948], pole: [-0.5349,-0.8076,-0.2482], roll: -0.9729, flex: -0.0605, radial: -0.5005, slant: 0.5558, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        cast: [
          {arm: [-0.0904,-0.3771,0.0358], pole: [-0.5314,0.0471,-0.8458], roll: -0.4637, flex: 0.1879, radial: 0.2786, slant: -0.1404, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0764,-0.3641,0.1011], pole: [-0.5385,-0.1186,-0.8342], roll: -0.7222, flex: 0.201, radial: 0.2071, slant: -0.0455, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0759,-0.3639,0.1134], pole: [-0.5359,-0.1475,-0.8313], roll: -0.7248, flex: 0.1832, radial: 0.1942, slant: -0.0287, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
      },
    },
    view: {
      ready: {arm: [0.0464,-0.1639,0.5104], pole: [0.2934,0.3493,0.8899], roll: -0.577, flex: 0.1988, radial: -0.3755, slant: 0.4116, flare: 0.0002, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
      guard: {arm: [0.0301,-0.1656,0.4801], pole: [0.3496,0.2803,0.894], roll: -0.2151, flex: 0.2579, radial: 0.0302, slant: 0.3913, flare: 0.8631, off: [-0.2748,-0.1196,0.5273], poleL: [-0.1259,0.7647,0.6319], spinL: 0, flatL: -0.0274, slantL: -0.2594, rollL: 0.1383, flexL: -0.586, radialL: 0.071, flareL: 1},
      stagger: [
        {arm: [-0.0334,-0.143,0.3519], pole: [-0.0118,0.4591,0.8883], roll: -0.9803, flex: -0.5923, radial: -0.1777, slant: 0.41, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        {arm: [-0.0404,-0.1878,0.3625], pole: [-0.1996,0.3281,0.9233], roll: -1.0388, flex: -0.6039, radial: -0.3853, slant: 0.4485, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        {arm: [0.0027,-0.1858,0.4332], pole: [0.2182,0.1529,0.9639], roll: -0.9178, flex: -0.3829, radial: -0.4587, slant: 0.4907, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
      ],
      moves: {
        cutA: [
          {arm: [0.02,-0.0515,0.4711], pole: [0.1868,0.5485,0.8151], roll: -0.735, flex: -0.3096, radial: 0.0814, slant: 0.387, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.0102,-0.0206,0.4618], pole: [0.1241,0.653,0.7471], roll: -0.8561, flex: -0.408, radial: 0.178, slant: 0.3811, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.2245,-0.053,0.5469], pole: [0.4172,0.3169,0.8518], roll: -1.0939, flex: -0.3122, radial: -0.5242, slant: 0.5644, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.4554,-0.0874,0.5142], pole: [0.4745,0.0658,0.8778], roll: -0.567, flex: 0.3581, radial: -0.511, slant: 0.5598, flare: 1, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.5573,-0.1613,0.4819], pole: [0.7124,-0.1368,0.6883], roll: -0.405, flex: 0.3535, radial: -0.5242, slant: 0.5608, flare: 0.9048, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        cutB: [
          {arm: [0.437,-0.0263,0.4413], pole: [0.4361,0.6251,0.6473], roll: -0.3355, flex: 0.1857, radial: -0.2719, slant: 0.3889, flare: 0.6899, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.4657,-0.0246,0.4234], pole: [0.4898,0.6535,0.5771], roll: -0.2954, flex: 0.1792, radial: -0.0395, slant: 0.3847, flare: 0.7248, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.3069,-0.0557,0.5509], pole: [-0.19,0.2444,0.9509], roll: -0.1578, flex: -0.0228, radial: -0.4981, slant: 0.5609, flare: 0.9196, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.0879,-0.0605,0.5111], pole: [-0.2186,0.0658,0.9736], roll: -0.5363, flex: -0.6316, radial: -0.524, slant: 0.5599, flare: 0.0467, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0554,-0.0765,0.4787], pole: [-0.3922,0.0111,0.9198], roll: -0.6991, flex: -0.7158, radial: -0.4391, slant: 0.5156, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        heavy: [
          {arm: [0.2292,0.1009,0.4418], pole: [0.2171,0.6644,0.7152], roll: -0.5442, flex: -0.2206, radial: -0.2802, slant: 0.3899, flare: 0.0934, off: [-0.4219,0.0163,0.4593], poleL: [-0.3367,0.7036,0.6258], spinL: 5.7665, flatL: 0, slantL: 0.3938, rollL: -0.8909, flexL: 0.0183, radialL: -0.3589, flareL: 0},
          {arm: [0.2597,0.14,0.402], pole: [0.1974,0.7592,0.6202], roll: -0.5551, flex: -0.3045, radial: 0.0643, slant: -0.0048, flare: 0.0494, off: [-0.4271,0.0887,0.4557], poleL: [-0.2171,0.792,0.5706], spinL: 6.336, flatL: 0, slantL: -0.0308, rollL: -0.6045, flexL: -0.1033, radialL: -0.104, flareL: 0},
          {arm: [0.2826,-0.0299,0.5202], pole: [0.2834,0.2463,0.9268], roll: -0.7224, flex: -0.2851, radial: -0.5245, slant: 0.5637, flare: 0, off: [-0.3652,-0.0572,0.4521], poleL: [-0.489,0.1227,0.8636], spinL: 5.7743, flatL: 0, slantL: 0.5162, rollL: -0.8648, flexL: -0.3966, radialL: -0.4422, flareL: 0},
          {arm: [0.2827,-0.0765,0.525], pole: [0.497,0.1684,0.8513], roll: -1.006, flex: -0.5713, radial: -0.5244, slant: 0.5604, flare: 0, off: [-0.3565,-0.0709,0.4496], poleL: [-0.5657,-0.0414,0.8236], spinL: 5.5896, flatL: 0, slantL: 0.5132, rollL: -0.9923, flexL: -0.5456, radialL: -0.468, flareL: 0},
          {arm: [0.2838,-0.0804,0.5183], pole: [0.5061,0.1302,0.8526], roll: -0.9928, flex: -0.5811, radial: -0.5246, slant: 0.5606, flare: 0, off: [-0.3569,-0.0736,0.4432], poleL: [-0.5804,-0.0627,0.8119], spinL: 5.6183, flatL: 0, slantL: 0.5083, rollL: -1.0165, flexL: -0.5708, radialL: -0.4637, flareL: 0},
        ],
        lunge: [
          {arm: [0.0132,-0.0634,0.3238], pole: [0.2148,-0.3433,0.9143], roll: -0.6725, flex: -0.074, radial: -0.4109, slant: 0.4457, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0025,-0.0674,0.262], pole: [0.1589,-0.444,0.8818], roll: -0.6997, flex: 0.0387, radial: -0.3696, slant: 0.4042, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.1219,-0.0057,0.5296], pole: [0.5311,-0.1072,0.8405], roll: -1.0022, flex: -0.3055, radial: -0.3176, slant: 0.5588, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.1972,-0.1091,0.5999], pole: [0.4243,0.2473,0.8711], roll: -1.1887, flex: -0.3772, radial: -0.5281, slant: 0.5711, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.199,-0.1041,0.5865], pole: [0.4432,0.2583,0.8584], roll: -1.0554, flex: -0.4536, radial: -0.5256, slant: 0.5634, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        cast: [
          {arm: [-0.0092,-0.2175,0.463], pole: [0.2079,0.4262,0.8804], roll: -0.7278, flex: 0.1791, radial: -0.3515, slant: 0.2933, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0466,-0.2687,0.419], pole: [0.174,0.4301,0.8858], roll: -0.9572, flex: 0.1287, radial: -0.2512, slant: 0.3875, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0431,-0.2556,0.4114], pole: [0.178,0.4336,0.8833], roll: -0.8651, flex: 0.0389, radial: -0.3505, slant: 0.2844, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
      },
    },
  },
  steady: {
    body: {
      ready: {arm: [-0.0584,-0.2731,0.279], pole: [-0.5284,-0.5488,-0.6478], roll: -0.9635, flex: 0.0928, radial: -0.3491, slant: 0.3421, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
      guard: {arm: [-0.0685,-0.2141,0.3522], pole: [-0.8622,-0.3407,-0.3749], roll: -0.3799, flex: 0.197, radial: -0.0194, slant: 0.181, flare: 0, off: [0.1579,0.1565,0.4992], poleL: [0.9462,-0.3235,-0.0091], spinL: 0, flatL: 0.3288, slantL: 0.3159, rollL: 1.0185, flexL: -0.3597, radialL: -0.2195, flareL: 0},
      stagger: [
        {arm: [-0.1788,-0.281,0.1524], pole: [0.3682,-0.6132,-0.6988], roll: -0.9952, flex: -0.6323, radial: 0.1798, slant: 0.3545, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        {arm: [-0.209,-0.3355,0.1847], pole: [0.3658,-0.6132,-0.7001], roll: -0.9824, flex: -0.6305, radial: -0.3557, slant: 0.4105, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        {arm: [-0.0666,-0.347,0.1828], pole: [-0.2803,-0.4048,-0.8704], roll: -0.9873, flex: -0.5738, radial: -0.4011, slant: 0.4464, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
      ],
      moves: {
        heavy: [
          {arm: [0.0508,0.1135,0.2962], pole: [-0.8165,-0.4784,0.3232], roll: -0.9915, flex: -0.566, radial: 0.0949, slant: 0.4418, flare: 0, off: [-0.0473,0.2905,0.3341], poleL: [0.439,-0.4739,0.7633], spinL: -1.4783, flatL: 0, slantL: 0.4191, rollL: -0.9988, flexL: -0.5781, radialL: -0.102, flareL: 0},
          {arm: [0.0538,0.3565,0.2607], pole: [-0.7943,-0.2759,0.5413], roll: -1.0282, flex: 0.2404, radial: 0.1678, slant: -0.0027, flare: 0, off: [-0.0063,0.5477,0.2829], poleL: [0.7069,0.1388,0.6935], spinL: -1.3449, flatL: 0, slantL: 0.3409, rollL: -0.9706, flexL: -0.5611, radialL: -0.0316, flareL: 0},
          {arm: [0.1696,-0.1218,0.3543], pole: [-0.2982,-0.9375,-0.1796], roll: -0.9644, flex: -0.5415, radial: -0.3191, slant: 0.551, flare: 0, off: [0.0602,0.0288,0.4357], poleL: [0.3529,-0.8676,-0.3503], spinL: -1.519, flatL: 0, slantL: 0.5597, rollL: -1.0936, flexL: -0.6346, radialL: -0.4399, flareL: 0},
          {arm: [0.1731,-0.2832,0.2456], pole: [-0.2605,-0.7184,-0.645], roll: -0.9652, flex: -0.5309, radial: -0.3524, slant: 0.559, flare: 0, off: [0.068,-0.1187,0.3649], poleL: [0.3379,-0.5676,-0.7507], spinL: -1.5005, flatL: 0, slantL: 0.5582, rollL: -1.0807, flexL: -0.6224, radialL: -0.4554, flareL: 0},
          {arm: [0.1734,-0.2904,0.2215], pole: [-0.3367,-0.6898,-0.6409], roll: -0.9857, flex: -0.643, radial: -0.4044, slant: 0.484, flare: 0, off: [0.0699,-0.1297,0.336], poleL: [0.3655,-0.4914,-0.7906], spinL: -1.3859, flatL: 0, slantL: 0.5415, rollL: -1.0673, flexL: -0.6096, radialL: -0.4493, flareL: 0},
        ],
        lunge: [
          {arm: [-0.1548,-0.2011,0.0749], pole: [-0.3193,-0.1048,-0.9418], roll: -0.973, flex: 0.1764, radial: -0.3819, slant: 0.4267, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.1726,-0.179,0.0433], pole: [-0.2586,0.0158,-0.9658], roll: -0.9479, flex: 0.2103, radial: -0.3576, slant: 0.3931, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0269,-0.175,0.2077], pole: [-0.6312,-0.5509,-0.546], roll: -1.0249, flex: -0.5406, radial: -0.441, slant: 0.5249, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.0173,-0.1733,0.3964], pole: [-0.4536,-0.8237,-0.3403], roll: -1.0691, flex: -0.3326, radial: -0.4506, slant: 0.5603, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.0186,-0.157,0.4834], pole: [-0.4327,-0.8622,-0.2634], roll: -1.0198, flex: -0.1238, radial: -0.4113, slant: 0.5588, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.0175,-0.1618,0.4897], pole: [-0.4639,-0.846,-0.263], roll: -0.9929, flex: -0.1054, radial: -0.4428, slant: 0.4877, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        riseA: [
          {arm: [-0.1121,-0.3572,0.1258], pole: [0.6672,-0.4249,-0.6117], roll: -1.0511, flex: -0.5673, radial: 0.0464, slant: 0.4039, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.1953,-0.4239,0.1355], pole: [0.8737,-0.4564,-0.1683], roll: -1.0433, flex: -0.7134, radial: 0.1925, slant: 0.3616, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.1148,-0.2629,0.31], pole: [0.0001,-0.7625,-0.6469], roll: -1.0842, flex: 0.2496, radial: -0.3824, slant: 0.538, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.2859,-0.112,0.1908], pole: [-0.3341,-0.9411,-0.052], roll: -1.1581, flex: 0.1486, radial: -0.5036, slant: 0.5614, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.3077,-0.053,0.12], pole: [-0.2391,-0.9516,0.193], roll: -1.0462, flex: 0.127, radial: -0.5001, slant: 0.559, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        cleaveB: [
          {arm: [0.2366,-0.0333,0.0965], pole: [-0.2918,-0.8597,0.4191], roll: -0.1321, flex: -0.1047, radial: -0.3998, slant: 0.4716, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.2451,-0.0087,0.0398], pole: [-0.0893,-0.9342,0.3455], roll: 0.4967, flex: 0.1895, radial: -0.4002, slant: 0.4846, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.0281,-0.1412,0.3371], pole: [0.2893,-0.8741,-0.3902], roll: 0.9364, flex: 0.2017, radial: -0.4382, slant: 0.5598, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.1178,-0.2748,0.4324], pole: [0.8445,-0.5253,-0.1037], roll: 0.9905, flex: -0.3224, radial: -0.5279, slant: 0.5653, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.1655,-0.3059,0.392], pole: [0.4864,-0.7765,-0.4006], roll: -0.1084, flex: -0.6744, radial: -0.4706, slant: 0.544, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        cast: [
          {arm: [-0.0915,-0.3618,0.0343], pole: [-0.469,0.0348,-0.8825], roll: -0.5257, flex: 0.2137, radial: 0.3149, slant: -0.1931, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0761,-0.3565,0.0888], pole: [-0.4372,-0.1283,-0.8901], roll: -0.7251, flex: 0.2222, radial: 0.2588, slant: -0.1231, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0782,-0.3531,0.1047], pole: [-0.4656,-0.1553,-0.8713], roll: -0.766, flex: 0.1964, radial: 0.2409, slant: -0.0953, flare: 0, off: [0,0,0], poleL: [0.6217,-0.6017,-0.5014], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
      },
    },
    view: {
      ready: {arm: [0.0473,-0.1013,0.5089], pole: [0.4269,0.1184,0.8965], roll: -0.8354, flex: -0.0892, radial: -0.3635, slant: 0.3983, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
      guard: {arm: [-0.0075,-0.1262,0.486], pole: [0.5221,0.2544,0.8141], roll: -0.5123, flex: 0.2635, radial: 0.0034, slant: 0.3846, flare: 0.863, off: [-0.2977,-0.0256,0.5155], poleL: [-0.2194,0.5982,0.7707], spinL: 0, flatL: -0.0039, slantL: 0.3411, rollL: 0.3501, flexL: -0.569, radialL: 0.0277, flareL: 1},
      stagger: [
        {arm: [-0.0251,-0.1597,0.3438], pole: [0.0658,0.4075,0.9108], roll: -1.0143, flex: -0.5983, radial: 0.1239, slant: 0.4076, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        {arm: [-0.0275,-0.1912,0.3514], pole: [-0.2517,0.4178,0.873], roll: -1.0221, flex: -0.6106, radial: -0.3479, slant: 0.4158, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        {arm: [0.0032,-0.1877,0.4173], pole: [0.1814,0.2434,0.9528], roll: -0.967, flex: -0.4014, radial: -0.4083, slant: 0.4411, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
      ],
      moves: {
        heavy: [
          {arm: [0.2196,0.0881,0.4452], pole: [0.2913,0.6055,0.7406], roll: -0.7548, flex: -0.2305, radial: -0.0033, slant: 0.3846, flare: 0.2411, off: [-0.4219,0.0225,0.4636], poleL: [-0.3378,0.7021,0.6269], spinL: -0.602, flatL: 0, slantL: 0.394, rollL: -0.8898, flexL: 0.0185, radialL: -0.3591, flareL: 0},
          {arm: [0.2571,0.1268,0.4095], pole: [0.2433,0.7861,0.5682], roll: -0.7602, flex: -0.3255, radial: 0.1922, slant: -0.0229, flare: 0.1949, off: [-0.4332,0.0917,0.4569], poleL: [-0.2075,0.774,0.5982], spinL: 0.1141, flatL: 0, slantL: -0.033, rollL: -0.5944, flexL: -0.159, radialL: -0.0815, flareL: 0},
          {arm: [0.2844,-0.0165,0.5202], pole: [0.2554,0.3116,0.9152], roll: -0.7939, flex: -0.2923, radial: -0.4269, slant: 0.56, flare: 0.0938, off: [-0.3678,-0.0356,0.4683], poleL: [-0.4908,0.1158,0.8636], spinL: -0.41, flatL: 0, slantL: 0.5219, rollL: -0.8645, flexL: -0.4256, radialL: -0.4446, flareL: 0},
          {arm: [0.2834,-0.0569,0.5236], pole: [0.444,0.2227,0.8679], roll: -0.9739, flex: -0.5616, radial: -0.4747, slant: 0.5446, flare: 0, off: [-0.3578,-0.0547,0.4626], poleL: [-0.5258,0.0361,0.8499], spinL: -0.6461, flatL: 0, slantL: 0.5595, rollL: -1.0292, flexL: -0.5688, radialL: -0.5184, flareL: 0},
          {arm: [0.2835,-0.0619,0.5159], pole: [0.4593,0.1755,0.8707], roll: -0.9746, flex: -0.5695, radial: -0.4688, slant: 0.5383, flare: 0, off: [-0.3584,-0.0584,0.4543], poleL: [-0.5367,-0.0001,0.8438], spinL: -0.6328, flatL: 0, slantL: 0.5589, rollL: -1.052, flexL: -0.5824, radialL: -0.5059, flareL: 0},
        ],
        lunge: [
          {arm: [0.0022,-0.065,0.3093], pole: [0.2797,-0.2197,0.9346], roll: -0.8428, flex: -0.1433, radial: -0.3672, slant: 0.4019, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0108,-0.0691,0.245], pole: [0.1898,-0.305,0.9333], roll: -0.8343, flex: -0.011, radial: -0.3419, slant: 0.384, flare: 0.0166, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.1271,-0.0032,0.5256], pole: [0.4931,-0.0557,0.8682], roll: -1.0156, flex: -0.3142, radial: -0.2515, slant: 0.4983, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.1999,-0.0852,0.5975], pole: [0.2985,0.3099,0.9027], roll: -1.1041, flex: -0.3413, radial: -0.5243, slant: 0.5666, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.1989,-0.0844,0.586], pole: [0.3401,0.3054,0.8894], roll: -1.0266, flex: -0.394, radial: -0.4976, slant: 0.5606, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        riseA: [
          {arm: [0.0988,-0.082,0.4363], pole: [-0.1075,0.3434,0.933], roll: -1.0428, flex: -0.6111, radial: -0.3501, slant: 0.4305, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.1059,-0.0888,0.4139], pole: [-0.4159,0.3398,0.8435], roll: -1.0804, flex: -0.6281, radial: -0.3757, slant: 0.4616, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.2106,-0.0714,0.5638], pole: [0.384,0.3031,0.8722], roll: -1.2276, flex: -0.2847, radial: -0.3314, slant: 0.5495, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.3262,-0.0399,0.5357], pole: [0.5483,0.5105,0.6624], roll: -1.026, flex: 0.1867, radial: -0.5164, slant: 0.5602, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.4047,0.0255,0.4777], pole: [0.4122,0.4248,0.806], roll: -0.7161, flex: 0.2309, radial: -0.0275, slant: 0.397, flare: 0.6501, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        cleaveB: [
          {arm: [0.3791,-0.0188,0.4416], pole: [0.4304,0.5669,0.7024], roll: -0.645, flex: -0.0248, radial: -0.0593, slant: 0.3844, flare: 0.5899, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.4291,0.0121,0.3992], pole: [0.4811,0.6502,0.5881], roll: -0.6098, flex: -0.1372, radial: -0.2867, slant: -0.0002, flare: 0.6336, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.2582,-0.055,0.5424], pole: [0.3266,0.2578,0.9093], roll: -0.6379, flex: -0.4002, radial: -0.5252, slant: 0.5626, flare: 0.4842, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.127,-0.0893,0.515], pole: [0.0141,-0.0481,0.9987], roll: -0.7616, flex: -0.6613, radial: -0.4695, slant: 0.5463, flare: 0.1544, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [0.0496,-0.1136,0.45], pole: [-0.1645,0.1326,0.9774], roll: -0.8329, flex: -0.6292, radial: -0.4918, slant: 0.5294, flare: 0.0005, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
        cast: [
          {arm: [-0.0251,-0.2153,0.4585], pole: [0.2576,0.3986,0.8802], roll: -0.8478, flex: 0.1847, radial: -0.3494, slant: 0.0834, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.0548,-0.2641,0.4048], pole: [0.2134,0.4161,0.8839], roll: -0.9899, flex: 0.0613, radial: -0.2478, slant: 0.1662, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
          {arm: [-0.059,-0.25,0.4045], pole: [0.2183,0.384,0.8971], roll: -0.9636, flex: 0.0621, radial: -0.3504, slant: 0.0296, flare: 0, off: [0,0,0], poleL: [-0.2007,0.6021,0.7727], spinL: 0, flatL: 0, slantL: 0.1, rollL: 0.35, flexL: 0.1, radialL: -0.05, flareL: 0},
        ],
      },
    },
  },
  heavy: {
    body: {
      ready: {arm: [0.0234,-0.2243,0.2907], pole: [-0.4028,-0.7401,-0.5386], roll: -1.0004, flex: 0.2032, radial: -0.0749, slant: -0.001, flare: 0, off: [0.0182,-0.0992,0.2666], poleL: [0.9373,-0.3439,-0.0565], spinL: -1.6, flatL: 0, slantL: 0.1, rollL: -0.3928, flexL: -0.3302, radialL: -0.0313, flareL: 0},
      guard: {arm: [-0.0894,-0.194,0.3157], pole: [-0.91,-0.1846,-0.3712], roll: -0.2246, flex: 0.2162, radial: 0.1394, slant: 0.3848, flare: 0, off: [0.0956,0.084,0.3447], poleL: [0.2318,-0.812,-0.5356], spinL: -0.5224, flatL: 0, slantL: 0.2732, rollL: -1.1029, flexL: -0.5844, radialL: 0.2457, flareL: 0},
      stagger: [
        {arm: [-0.0588,-0.2558,0.3729], pole: [-0.1205,-0.8097,-0.5744], roll: -0.9814, flex: -0.6164, radial: -0.0072, slant: 0.3929, flare: 0, off: [-0.0537,-0.0798,0.2572], poleL: [0.9222,-0.383,0.0527], spinL: -0.6893, flatL: 0, slantL: 0.3417, rollL: -0.6539, flexL: -0.134, radialL: -0.2764, flareL: 0},
        {arm: [-0.0691,-0.3038,0.418], pole: [-0.0203,-0.8071,-0.5901], roll: -0.9863, flex: -0.6135, radial: -0.2025, slant: 0.3938, flare: 0, off: [-0.0631,-0.0963,0.2569], poleL: [0.9579,-0.2847,0.0358], spinL: -0.5241, flatL: 0, slantL: 0.4436, rollL: -0.8542, flexL: -0.2027, radialL: -0.3947, flareL: 0},
        {arm: [0.0365,-0.3017,0.312], pole: [-0.1457,-0.7197,-0.6788], roll: -0.9812, flex: -0.6242, radial: -0.3591, slant: 0.4138, flare: 0, off: [-0.0192,-0.1018,0.2363], poleL: [0.9231,-0.2911,-0.2513], spinL: -0.9648, flatL: 0, slantL: 0.3551, rollL: -0.937, flexL: -0.398, radialL: -0.3273, flareL: 0},
      ],
      moves: {
        sweepA: [
          {arm: [-0.0667,-0.2505,0.2182], pole: [0.2817,-0.6719,-0.685], roll: -1.1266, flex: 0.1693, radial: 0.191, slant: -0.0249, flare: 0, off: [-0.0734,-0.0021,0.2863], poleL: [0.8375,-0.2799,0.4693], spinL: -1.5585, flatL: 0, slantL: 0.4586, rollL: -0.2858, flexL: -0.0345, radialL: -0.3715, flareL: 0},
          {arm: [-0.1282,-0.2315,0.1944], pole: [0.4279,-0.7084,-0.5614], roll: -1.1014, flex: 0.2099, radial: 0.2072, slant: -0.0497, flare: 0, off: [-0.1549,0.0194,0.2615], poleL: [0.7492,-0.3231,0.5783], spinL: -1.6644, flatL: 0, slantL: 0.4651, rollL: -0.1864, flexL: 0.1664, radialL: -0.4028, flareL: 0},
          {arm: [0.1323,-0.2755,0.2823], pole: [-0.2502,-0.749,-0.6136], roll: -1.0339, flex: 0.0833, radial: -0.3542, slant: 0.5165, flare: 0, off: [0.0598,-0.0916,0.2526], poleL: [0.6155,-0.478,-0.6266], spinL: -1.907, flatL: 0, slantL: 0.1137, rollL: -0.9459, flexL: -0.1831, radialL: -0.3499, flareL: 0},
          {arm: [0.2464,-0.2589,0.1588], pole: [-0.6873,-0.7187,-0.1056], roll: -1.0812, flex: -0.0434, radial: -0.5249, slant: 0.5608, flare: 0, off: [0.1312,-0.1289,0.2044], poleL: [0.2975,-0.5718,-0.7646], spinL: -2.1891, flatL: 0, slantL: -0.1523, rollL: -1.2704, flexL: 0.1947, radialL: -0.093, flareL: 0},
          {arm: [0.2717,-0.2274,0.1372], pole: [-0.6199,-0.7817,-0.068], roll: -1.0605, flex: 0.18, radial: -0.5239, slant: 0.5595, flare: 0, off: [0.16,-0.1116,0.1945], poleL: [0.2517,-0.617,-0.7456], spinL: -2.3241, flatL: 0, slantL: -0.0944, rollL: -1.1223, flexL: 0.157, radialL: 0.0503, flareL: 0},
        ],
        sweepB: [
          {arm: [0.1637,-0.1434,0.1355], pole: [-0.6935,-0.716,0.08], roll: -0.0916, flex: -0.3779, radial: -0.3579, slant: 0.3909, flare: 0, off: [0.0699,-0.1166,0.2769], poleL: [0.4726,-0.683,-0.5569], spinL: -1.1027, flatL: 0, slantL: -0.2339, rollL: -0.6168, flexL: 0.0657, radialL: 0.3435, flareL: 0},
          {arm: [0.1622,-0.1341,0.0599], pole: [-0.6534,-0.7522,0.0854], roll: 0.6032, flex: -0.5617, radial: -0.3468, slant: 0.3895, flare: 0, off: [0.1099,-0.0897,0.2965], poleL: [0.3194,-0.7537,-0.5745], spinL: -0.591, flatL: 0, slantL: -0.3023, rollL: -0.4322, flexL: -0.0109, radialL: 0.3928, flareL: 0},
          {arm: [0.1245,-0.2226,0.3063], pole: [0.0245,-0.8039,-0.5943], roll: 0.2408, flex: -0.2892, radial: -0.5298, slant: 0.5691, flare: 0, off: [-0.0157,-0.1441,0.2518], poleL: [0.7477,-0.4548,-0.4838], spinL: -0.6817, flatL: 0, slantL: 0.3363, rollL: -0.883, flexL: -0.1126, radialL: 0.1814, flareL: 0},
          {arm: [-0.037,-0.1751,0.4329], pole: [0.2152,-0.9116,-0.3503], roll: -0.7117, flex: -0.5751, radial: -0.4101, slant: 0.4517, flare: 0, off: [-0.0528,0.0063,0.3233], poleL: [0.947,-0.3073,-0.093], spinL: -1.1133, flatL: 0, slantL: 0.5498, rollL: -0.9995, flexL: -0.3557, radialL: -0.3961, flareL: 0},
          {arm: [-0.0985,-0.1679,0.4155], pole: [0.1379,-0.9292,-0.3428], roll: -0.9635, flex: -0.5712, radial: -0.2647, slant: 0.3848, flare: 0, off: [-0.0816,0.0347,0.307], poleL: [0.9732,-0.2005,0.1128], spinL: -1.0107, flatL: 0, slantL: 0.5329, rollL: -0.7826, flexL: -0.378, radialL: -0.4093, flareL: 0},
        ],
        heavy: [
          {arm: [0.0541,0.1071,0.2795], pole: [-0.7514,-0.5544,0.3579], roll: -0.9921, flex: -0.5588, radial: -0.0673, slant: 0.4348, flare: 0, off: [-0.0222,0.1687,0.3355], poleL: [0.5941,-0.6706,0.4442], spinL: -1.2647, flatL: 0, slantL: 0.4081, rollL: -0.4865, flexL: -0.4698, radialL: -0.0794, flareL: 0},
          {arm: [0.0839,0.3368,0.2705], pole: [-0.8116,-0.2294,0.5373], roll: -0.9949, flex: 0.2208, radial: 0.1748, slant: 0.1249, flare: 0, off: [0.0189,0.455,0.3806], poleL: [0.6837,-0.2445,0.6876], spinL: -1.1708, flatL: 0, slantL: 0.2545, rollL: -0.5541, flexL: -0.5501, radialL: 0.0141, flareL: 0},
          {arm: [0.1766,-0.1428,0.3591], pole: [-0.3208,-0.9237,-0.2095], roll: -1.0257, flex: -0.5072, radial: -0.4059, slant: 0.5598, flare: 0, off: [0.0756,-0.0164,0.325], poleL: [0.5667,-0.6396,-0.5194], spinL: -1.3876, flatL: 0, slantL: 0.4774, rollL: -0.9328, flexL: -0.6084, radialL: -0.3117, flareL: 0},
          {arm: [0.1892,-0.2874,0.2428], pole: [-0.1959,-0.7049,-0.6818], roll: -1.0374, flex: -0.5342, radial: -0.4476, slant: 0.5608, flare: 0, off: [0.0935,-0.0918,0.2641], poleL: [0.534,-0.2998,-0.7906], spinL: -1.5298, flatL: 0, slantL: 0.4905, rollL: -1.0291, flexL: -0.6145, radialL: -0.3885, flareL: 0},
          {arm: [0.1892,-0.2887,0.2264], pole: [-0.2658,-0.6967,-0.6663], roll: -1.0251, flex: -0.6415, radial: -0.4576, slant: 0.5382, flare: 0, off: [0.0946,-0.091,0.2463], poleL: [0.5762,-0.255,-0.7765], spinL: -1.3781, flatL: 0, slantL: 0.4764, rollL: -1.0186, flexL: -0.6154, radialL: -0.3654, flareL: 0},
        ],
        lunge: [
          {arm: [-0.0648,-0.0727,0.1829], pole: [-0.483,-0.7413,-0.466], roll: -0.9878, flex: -0.4748, radial: 0.1843, slant: 0.0904, flare: 0, off: [-0.105,0.0578,0.2626], poleL: [0.6666,-0.5774,0.4714], spinL: -1.706, flatL: 0, slantL: 0.4091, rollL: -0.2497, flexL: -0.0181, radialL: -0.1976, flareL: 0},
          {arm: [-0.0867,-0.012,0.1812], pole: [-0.3782,-0.8939,-0.2404], roll: -0.9805, flex: -0.5621, radial: 0.2262, slant: -0.0465, flare: 0, off: [-0.1269,0.2389,0.2766], poleL: [0.2019,-0.1115,0.973], spinL: -1.4632, flatL: 0, slantL: 0.5635, rollL: -0.8995, flexL: -0.3266, radialL: -0.5242, flareL: 0},
          {arm: [0.1291,-0.192,0.2901], pole: [-0.3986,-0.8364,-0.3762], roll: -1.0201, flex: -0.3945, radial: -0.3866, slant: 0.559, flare: 0, off: [0.0511,-0.0463,0.2848], poleL: [0.6001,-0.6439,-0.4746], spinL: -1.4631, flatL: 0, slantL: 0.235, rollL: -0.9876, flexL: -0.5646, radialL: -0.3015, flareL: 0},
          {arm: [0.184,-0.2588,0.2011], pole: [-0.3251,-0.7134,-0.6207], roll: -1.0753, flex: -0.4783, radial: -0.474, slant: 0.5615, flare: 0, off: [0.1291,-0.0541,0.236], poleL: [0.4047,-0.5221,-0.7508], spinL: -1.7862, flatL: 0, slantL: 0.3488, rollL: -1.2153, flexL: -0.6046, radialL: -0.3852, flareL: 0},
          {arm: [0.1925,-0.2457,0.1716], pole: [-0.3556,-0.7063,-0.6121], roll: -1.0657, flex: -0.5678, radial: -0.474, slant: 0.5544, flare: 0, off: [0.1496,-0.0423,0.2147], poleL: [0.3754,-0.5026,-0.7788], spinL: -1.8642, flatL: 0, slantL: 0.2698, rollL: -1.3078, flexL: -0.5742, radialL: -0.4468, flareL: 0},
        ],
        cast: [
          {arm: [-0.0648,-0.0727,0.1829], pole: [-0.483,-0.7413,-0.466], roll: -0.9878, flex: -0.4748, radial: 0.1843, slant: 0.0904, flare: 0, off: [-0.105,0.0578,0.2626], poleL: [0.6666,-0.5774,0.4714], spinL: -1.706, flatL: 0, slantL: 0.4091, rollL: -0.2497, flexL: -0.0181, radialL: -0.1976, flareL: 0},
          {arm: [-0.0867,-0.012,0.1812], pole: [-0.3782,-0.8939,-0.2404], roll: -0.9805, flex: -0.5621, radial: 0.2262, slant: -0.0465, flare: 0, off: [-0.1269,0.2389,0.2766], poleL: [0.2019,-0.1115,0.973], spinL: -1.4632, flatL: 0, slantL: 0.5635, rollL: -0.8995, flexL: -0.3266, radialL: -0.5242, flareL: 0},
          {arm: [0.1291,-0.192,0.2901], pole: [-0.3986,-0.8364,-0.3762], roll: -1.0201, flex: -0.3945, radial: -0.3866, slant: 0.559, flare: 0, off: [0.0511,-0.0463,0.2848], poleL: [0.6001,-0.6439,-0.4746], spinL: -1.4631, flatL: 0, slantL: 0.235, rollL: -0.9876, flexL: -0.5646, radialL: -0.3015, flareL: 0},
          {arm: [0.184,-0.2588,0.2011], pole: [-0.3251,-0.7134,-0.6207], roll: -1.0753, flex: -0.4783, radial: -0.474, slant: 0.5615, flare: 0, off: [0.1291,-0.0541,0.236], poleL: [0.4047,-0.5221,-0.7508], spinL: -1.7862, flatL: 0, slantL: 0.3488, rollL: -1.2153, flexL: -0.6046, radialL: -0.3852, flareL: 0},
          {arm: [0.1925,-0.2457,0.1716], pole: [-0.3556,-0.7063,-0.6121], roll: -1.0657, flex: -0.5678, radial: -0.474, slant: 0.5544, flare: 0, off: [0.1496,-0.0423,0.2147], poleL: [0.3754,-0.5026,-0.7788], spinL: -1.8642, flatL: 0, slantL: 0.2698, rollL: -1.3078, flexL: -0.5742, radialL: -0.4468, flareL: 0},
        ],
      },
    },
    view: {
      ready: {arm: [0.144,-0.228,0.5157], pole: [0.2394,0.5271,0.8154], roll: -0.6884, flex: -0.4776, radial: -0.3525, slant: 0.387, flare: 0.0001, off: [-0.4921,-0.3766,0.4821], poleL: [-0.4734,0.3278,0.8176], spinL: -0.5445, flatL: 0, slantL: 0.4058, rollL: -0.6775, flexL: 0.1757, radialL: -0.3717, flareL: 0},
      guard: {arm: [0.0483,-0.1553,0.5375], pole: [0.4406,0.2607,0.859], roll: -0.2839, flex: 0.2781, radial: -0.0544, slant: 0.3959, flare: 0.9533, off: [-0.306,-0.17,0.6547], poleL: [-0.6761,0.604,0.422], spinL: -1.2407, flatL: 0, slantL: -0.073, rollL: -1.1822, flexL: 0.1748, radialL: 0.2269, flareL: 0},
      stagger: [
        {arm: [0.0426,-0.1664,0.4435], pole: [-0.1487,0.4614,0.8746], roll: -1.0158, flex: -0.6125, radial: -0.3589, slant: 0.4332, flare: 0, off: [-0.5494,-0.2422,0.4376], poleL: [-0.6399,0.2126,0.7385], spinL: -0.3447, flatL: 0, slantL: 0.5457, rollL: -0.2999, flexL: 0.2772, radialL: -0.467, flareL: 0},
        {arm: [0.0557,-0.2048,0.4456], pole: [-0.246,0.2996,0.9218], roll: -1.0664, flex: -0.6076, radial: -0.4018, slant: 0.4707, flare: 0, off: [-0.5404,-0.24,0.4084], poleL: [-0.5899,0.0668,0.8047], spinL: -0.0478, flatL: 0, slantL: 0.5585, rollL: -0.0711, flexL: 0.2569, radialL: -0.4887, flareL: 0},
        {arm: [0.1021,-0.2012,0.4925], pole: [0.1221,0.2674,0.9558], roll: -0.9832, flex: -0.5758, radial: -0.4216, slant: 0.4632, flare: 0, off: [-0.5136,-0.2587,0.3926], poleL: [-0.4999,-0.0037,0.8661], spinL: -0.2974, flatL: 0, slantL: 0.5376, rollL: -0.4694, flexL: 0.0387, radialL: -0.4876, flareL: 0},
      ],
      moves: {
        sweepA: [
          {arm: [0.1035,-0.131,0.4717], pole: [-0.202,0.4959,0.8445], roll: -1.0767, flex: -0.6472, radial: -0.2377, slant: 0.4505, flare: 0, off: [-0.4958,-0.1906,0.4836], poleL: [-0.6249,0.2523,0.7388], spinL: -0.119, flatL: 0, slantL: 0.4925, rollL: -0.0134, flexL: 0.3245, radialL: -0.4042, flareL: 0},
          {arm: [0.0192,-0.1749,0.4496], pole: [0.497,0.7131,0.4945], roll: -1.1115, flex: -0.5687, radial: 0.3002, slant: -0.0678, flare: 0, off: [-0.528,-0.1826,0.5006], poleL: [-0.5591,0.4722,0.6815], spinL: -0.5422, flatL: 0, slantL: 0.3856, rollL: 0.5088, flexL: 0.2595, radialL: -0.0404, flareL: 0},
          {arm: [0.2546,-0.1268,0.6064], pole: [0.5171,0.2602,0.8154], roll: -1.2487, flex: -0.3566, radial: -0.3806, slant: 0.5601, flare: 0, off: [-0.4673,-0.1261,0.41], poleL: [-0.3239,-0.1165,0.9389], spinL: -0.2638, flatL: 0, slantL: 0.5609, rollL: -0.3574, flexL: -0.5777, radialL: -0.5242, flareL: 0},
          {arm: [0.3992,-0.1937,0.6187], pole: [0.8213,0.4888,0.2941], roll: -1.3486, flex: -0.3112, radial: -0.5208, slant: 0.5656, flare: 0, off: [-0.4474,-0.1985,0.3877], poleL: [-0.1519,0.0276,0.988], spinL: -1.3482, flatL: 0, slantL: 0.4687, rollL: -1.1433, flexL: -0.7683, radialL: -0.1547, flareL: 0},
          {arm: [0.4696,-0.067,0.5462], pole: [0.6323,0.4825,0.6061], roll: -0.8226, flex: 0.2529, radial: -0.3878, slant: 0.4402, flare: 0.7439, off: [-0.3227,-0.278,0.5244], poleL: [-0.6845,0.4143,0.5998], spinL: -1.0947, flatL: 0, slantL: -0.0901, rollL: -1.1004, flexL: -0.1599, radialL: 0.188, flareL: 0},
        ],
        sweepB: [
          {arm: [0.4191,-0.0906,0.503], pole: [0.4898,0.5723,0.6577], roll: -0.4047, flex: 0.2068, radial: -0.3367, slant: 0.392, flare: 0.7867, off: [-0.4284,-0.2887,0.573], poleL: [-0.7071,0.6057,0.3649], spinL: -1.1122, flatL: 0, slantL: -0.1027, rollL: -0.9735, flexL: 0.1847, radialL: 0.2103, flareL: 0},
          {arm: [0.436,-0.0903,0.473], pole: [0.5305,0.6028,0.596], roll: -0.3741, flex: 0.1039, radial: -0.0275, slant: 0.3843, flare: 0.7832, off: [-0.3976,-0.2556,0.596], poleL: [-0.5666,0.6781,0.4682], spinL: -0.9149, flatL: 0, slantL: -0.1, rollL: -0.9865, flexL: 0.1792, radialL: 0.2668, flareL: 0},
          {arm: [0.2859,-0.1057,0.5636], pole: [0.274,0.0487,0.9605], roll: -0.4996, flex: -0.3955, radial: -0.5301, slant: 0.5694, flare: 0.3855, off: [-0.4568,-0.3117,0.4881], poleL: [-0.823,0.5483,-0.1483], spinL: -1.7015, flatL: 0, slantL: 0.1045, rollL: -1.0298, flexL: 0.1169, radialL: 0.1766, flareL: 0},
          {arm: [0.154,-0.102,0.5439], pole: [-0.4112,0.0463,0.9104], roll: -0.5653, flex: -0.5316, radial: -0.5244, slant: 0.5639, flare: 0.1991, off: [-0.4579,-0.1886,0.5099], poleL: [-0.7871,-0.0848,0.6109], spinL: -0.2224, flatL: 0, slantL: 0.5608, rollL: -0.8106, flexL: 0.1892, radialL: -0.5245, flareL: 0},
          {arm: [0.0947,-0.0849,0.5036], pole: [-0.4707,0.1687,0.866], roll: -0.7237, flex: -0.6991, radial: -0.3872, slant: 0.4593, flare: 0, off: [-0.5123,-0.163,0.5275], poleL: [-0.7503,0.0884,0.6551], spinL: 0.0001, flatL: 0, slantL: 0.56, rollL: -0.2729, flexL: 0.4125, radialL: -0.4934, flareL: 0},
        ],
        heavy: [
          {arm: [0.2454,0.0862,0.4696], pole: [0.1971,0.7123,0.6736], roll: -0.6639, flex: -0.1845, radial: -0.3184, slant: 0.3933, flare: 0.0713, off: [-0.4234,-0.0817,0.4768], poleL: [-0.4265,0.5188,0.7409], spinL: -0.5657, flatL: 0, slantL: 0.2163, rollL: -0.7189, flexL: 0.1236, radialL: -0.3522, flareL: 0},
          {arm: [0.2786,0.1338,0.4207], pole: [0.1617,0.7729,0.6136], roll: -0.6601, flex: -0.2326, radial: 0.1044, slant: -0.0082, flare: 0.0739, off: [-0.4435,0.014,0.5507], poleL: [-0.2115,0.7574,0.6177], spinL: 0.1793, flatL: 0, slantL: -0.0377, rollL: -0.5335, flexL: -0.1314, radialL: -0.0354, flareL: 0},
          {arm: [0.287,-0.0545,0.5668], pole: [0.3045,0.3042,0.9026], roll: -0.8787, flex: -0.3036, radial: -0.5189, slant: 0.5625, flare: 0, off: [-0.3917,-0.1172,0.4009], poleL: [-0.4428,0.0646,0.8943], spinL: -0.4415, flatL: 0, slantL: 0.5254, rollL: -0.7693, flexL: -0.3578, radialL: -0.4466, flareL: 0},
          {arm: [0.2954,-0.0941,0.5634], pole: [0.4738,0.1949,0.8588], roll: -1.0427, flex: -0.5804, radial: -0.5243, slant: 0.5605, flare: 0, off: [-0.3744,-0.1032,0.3877], poleL: [-0.5481,-0.0912,0.8314], spinL: -0.5872, flatL: 0, slantL: 0.5125, rollL: -0.9691, flexL: -0.49, radialL: -0.4751, flareL: 0},
          {arm: [0.2966,-0.0978,0.5571], pole: [0.4847,0.1595,0.86], roll: -1.0274, flex: -0.5926, radial: -0.5247, slant: 0.5608, flare: 0, off: [-0.3751,-0.1056,0.3788], poleL: [-0.4895,-0.1151,0.8644], spinL: -0.5698, flatL: 0, slantL: 0.5446, rollL: -0.9716, flexL: -0.4202, radialL: -0.4853, flareL: 0},
        ],
        lunge: [
          {arm: [0.0815,-0.0074,0.485], pole: [0.2622,0.6536,0.71], roll: -0.8398, flex: -0.4144, radial: -0.1001, slant: 0.3881, flare: 0, off: [-0.5272,-0.1377,0.5112], poleL: [-0.5715,0.5277,0.6284], spinL: -0.8073, flatL: 0, slantL: 0.4105, rollL: -0.47, flexL: 0.2208, radialL: -0.3662, flareL: 0},
          {arm: [0.0663,0.0219,0.4599], pole: [0.2258,0.7484,0.6236], roll: -0.893, flex: -0.2259, radial: 0.1752, slant: 0.151, flare: 0, off: [-0.5375,-0.0662,0.5683], poleL: [-0.5433,0.689,0.4797], spinL: -0.6665, flatL: 0, slantL: 0.3169, rollL: 0.0056, flexL: 0.2534, radialL: -0.1137, flareL: 0},
          {arm: [0.2638,-0.0913,0.591], pole: [0.4104,0.2884,0.8651], roll: -1.0485, flex: -0.3336, radial: -0.4611, slant: 0.5614, flare: 0, off: [-0.4457,-0.123,0.4054], poleL: [-0.3115,-0.0457,0.9492], spinL: -0.1925, flatL: 0, slantL: 0.5587, rollL: -0.4356, flexL: -0.4532, radialL: -0.4782, flareL: 0},
          {arm: [0.3231,-0.1619,0.5873], pole: [0.6811,0.1707,0.712], roll: -1.062, flex: -0.5609, radial: -0.4957, slant: 0.5588, flare: 0, off: [-0.4122,-0.148,0.3847], poleL: [-0.3208,-0.2043,0.9249], spinL: -0.3795, flatL: 0, slantL: 0.5263, rollL: -0.8264, flexL: -0.5975, radialL: -0.4741, flareL: 0},
          {arm: [0.3317,-0.1643,0.5775], pole: [0.7207,0.1688,0.6724], roll: -1.0558, flex: -0.5585, radial: -0.4876, slant: 0.5583, flare: 0, off: [-0.4021,-0.1573,0.3685], poleL: [-0.3084,-0.126,0.9429], spinL: -0.5666, flatL: 0, slantL: 0.5348, rollL: -0.9711, flexL: -0.5757, radialL: -0.459, flareL: 0},
        ],
        cast: [
          {arm: [0.0815,-0.0074,0.485], pole: [0.2622,0.6536,0.71], roll: -0.8398, flex: -0.4144, radial: -0.1001, slant: 0.3881, flare: 0, off: [-0.5272,-0.1377,0.5112], poleL: [-0.5715,0.5277,0.6284], spinL: -0.8073, flatL: 0, slantL: 0.4105, rollL: -0.47, flexL: 0.2208, radialL: -0.3662, flareL: 0},
          {arm: [0.0663,0.0219,0.4599], pole: [0.2258,0.7484,0.6236], roll: -0.893, flex: -0.2259, radial: 0.1752, slant: 0.151, flare: 0, off: [-0.5375,-0.0662,0.5683], poleL: [-0.5433,0.689,0.4797], spinL: -0.6665, flatL: 0, slantL: 0.3169, rollL: 0.0056, flexL: 0.2534, radialL: -0.1137, flareL: 0},
          {arm: [0.2638,-0.0913,0.591], pole: [0.4104,0.2884,0.8651], roll: -1.0485, flex: -0.3336, radial: -0.4611, slant: 0.5614, flare: 0, off: [-0.4457,-0.123,0.4054], poleL: [-0.3115,-0.0457,0.9492], spinL: -0.1925, flatL: 0, slantL: 0.5587, rollL: -0.4356, flexL: -0.4532, radialL: -0.4782, flareL: 0},
          {arm: [0.3231,-0.1619,0.5873], pole: [0.6811,0.1707,0.712], roll: -1.062, flex: -0.5609, radial: -0.4957, slant: 0.5588, flare: 0, off: [-0.4122,-0.148,0.3847], poleL: [-0.3208,-0.2043,0.9249], spinL: -0.3795, flatL: 0, slantL: 0.5263, rollL: -0.8264, flexL: -0.5975, radialL: -0.4741, flareL: 0},
          {arm: [0.3317,-0.1643,0.5775], pole: [0.7207,0.1688,0.6724], roll: -1.0558, flex: -0.5585, radial: -0.4876, slant: 0.5583, flare: 0, off: [-0.4021,-0.1573,0.3685], poleL: [-0.3084,-0.126,0.9429], spinL: -0.5666, flatL: 0, slantL: 0.5348, rollL: -0.9711, flexL: -0.5757, radialL: -0.459, flareL: 0},
        ],
      },
    },
  },
};
