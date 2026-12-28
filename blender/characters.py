"""Articulated character parts and practice-court equipment, measured in metres.

Each asset uses the local pivot of its matching game object. Geometry is static,
so palette overrides and player animations can share the exported buffers.
"""
from math import sin, cos, pi
from forge import Asset

INK = 0x15213A
DARK = 0x0B1121
MINT = 0x55EACB
WHITE = 0xFFF8E6
CREAM = 0xFFEBC9
GINGER = 0xFF9442
RUST = 0xCB5220
GOLD = 0xFFB94C
SILVER = 0xA4B2C5
STEEL = 0x495C79


def arc(cx, cy, z, rx, ry, start, end, n):
    return [(cx + rx*cos(t), cy + ry*sin(t), z)
            for t in [start + (end-start)*i/n for i in range(n+1)]]


def fan():
    # One blink pivot per eye, with the two catchlights on the same side.
    a = Asset('supporterEye')
    a.ellipsoid(0xFFFFF8, 0, 0, 0, .044, .040, .020, n=16, rings=8)
    a.ellipsoid(0x392430, 0, .001, .014, .0305, .035, .011, n=16, rings=6)
    a.ellipsoid(('iris', 0x8F5436), 0, -.005, .018, .027, .028, .009, n=12, rings=6)
    a.ellipsoid(0x1A1222, 0, .002, .023, .020, .0245, .007, n=14, rings=6)
    a.ellipsoid(('glowIris',0xFFFFFF), -.009, .0135, .0295, .0088, .009, .0035, n=9, rings=5)
    a.ellipsoid(0xFFE3C1, .010, -.011, .029, .0036, .0036, .002, n=7, rings=4)
    a.tube(0x372333, [(-.039,.016,.007),(-.031,.029,.010),(-.015,.037,.011),
                       (0,.040,.011),(.015,.037,.011),(.031,.029,.010),(.039,.016,.007)], .003, n=5)

    # Tapered brow, rather than scaling an ellipse when changing expression.
    a=Asset('supporterBrow')
    a.tube(0xFFFFFF,[(-.039,-.004,.001),(-.021,.001,0),(-.002,.004,.002),
                     (.019,.004,.001),(.036,-.002,0),(.042,-.006,-.001)], .0072,n=6)

    # Low, stepped rubber sole. The lace pairs move with the ankle and
    # preserve the boot's original external contact surface.
    a=Asset('trainerTrim')
    for i in range(3):
        y=.076-.014*i
        z=.051+.026*i
        a.tube(0xE0EBF2,[(-.046,y-.003,z),(-.021,y+.002,z+.005),
                        (.021,y+.002,z-.003),(.046,y-.003,z+.002)],.0048,n=5)
    a.box(0x667990,0,.075,.024,.047,.008,.015,rot=(.3,0,0))
    for s in (-1,1):
        a.tube(0xC0D0E3, [(s*.076,.016,-.031),(s*.078,.003,.008),
                           (s*.079,-.014,.045),(s*.077,-.018,.10)], .005,n=5)
        a.tube(('accent',0xFF9B50),[(s*.079,.002,.014),(s*.081,-.013,.021),
                                    (s*.081,-.027,.024)],.006,n=5)
    a.box(0x7386A0,0,.014,-.093,.030,.065,.009,bevel=.0025)
    a.box(0xF4EADC,0,.021,-.098,.024,.008,.004)

    # Finger creases are cut into a single continuous mitt, with a separate
    # thumb pivot and four live fingers on open-palm gestures.
    a=Asset('fanPalm')
    a.loft(0xFFFFFF,[(-1,.39,.39,.08),(-.89,.77,.74,.07),(-.66,.92,.92,.05),
                     (-.24,1,.96,.02),(.20,.996,.93),(.54,.78,.83,-.045),
                     (.89,.58,.67),(.99,.48,.52)],n=12,power=.8)
    for i in range(4):
        x=(i-1.5)*.43
        a.ellipsoid(0xFFFFFF,x,-.53+.045*abs(i-1.5),.61-.17*abs(x),
                    .247,.376-.046*abs(x),.375,n=7,rings=5)

    # The preview plinth has fine radial grooves and a raised edge; it fits
    # below the avatar's locked floor and never changes its measured height.
    a=Asset('displayTurntable')
    a.cyl(0x131E36,0,-.078,0,.67,.058,n=36,rt=.665)
    a.cyl(0x51C8C4,0,-.046,0,.665,.013,n=36)
    a.cyl(0x233249,0,-.032,0,.668,.018,n=36,rt=.655)
    a.cyl(0x607593,0,-.019,0,.655,.012,n=36,rt=.635)
    a.cyl(0x364962,0,-.009,0,.637,.012,n=36,rt=.629)
    a.cyl(0x22324D,0,-.003,0,.493,.003,n=32)
    for j in range(24):
        t=2*pi*j/24
        a.box(0xBFCFDC if j%3==0 else 0x758CA4,.571*sin(t),-.001,.571*cos(t),
              .012,.002,.057 if j%3==0 else .031,rot=(0,t,0))


def mascot():
    # Sculpted ear wedges and separate inner ear panels. A strip of fur
    # remains visible between the ear and the headphone yoke in rear view.
    a=Asset('orangeHead')
    a.loft(GINGER,[(-.268,.097,.107,.021),(-.249,.19,.18,.013),
                   (-.197,.276,.25,.009),(-.12,.336,.285,.006),
                   (-.045,.359,.307,.005),(.045,.352,.31),
                   (.126,.316,.276,-.005),(.201,.261,.219,-.009),
                   (.254,.181,.153,-.016),(.278,.081,.077,-.018)],n=24,power=.94)
    a.ellipsoid(CREAM,0,-.117,.206,.277,.135,.119,n=20,rings=10)
    a.ellipsoid(0x4A2832,0,-.059,.326,.029,.020,.015,n=11,rings=5)
    for s in (-1,1):
        a.loft(GINGER,[(.109,.127,.093,-.011,.196*s),(.182,.121,.082,-.017,.216*s),
                       (.275,.081,.057,-.022,.25*s),(.34,.043,.030,-.024,.282*s),
                       (.378,.009,.009,-.019,.30*s)],n=9,power=.9)
        a.loft(0xF37462,[(.174,.068,.019,.057,.241*s),(.201,.070,.021,.052,.251*s),
                           (.289,.031,.012,.025,.278*s),(.334,.007,.004,.004,.294*s)],n=7)
        # Tapered tabby streaks follow the cheeks.
        a.ellipsoid(0xF06B52,s*.225,-.062,.248,.043,.017,.012,n=10,rings=5,
                    rot=(0,s*.58,0))
        for i in range(2):
            a.tube(0xA64A28,[(s*.216,-.101-.031*i,.276),(s*.252,-.092-.033*i,.265),
                             (s*.281,-.080-.032*i,.247)],.005,n=5)
        # Headset has a set-in cushion, steel bezel and a mint grille.
        for off,r,h,c in [(.339,.142,.071,DARK),(.38,.126,.052,0x344461),
                          (.405,.112,.019,MINT),(.416,.092,.018,INK),(.428,.053,.013,0x435675)]:
            a.cyl(c,s*off,-.019,-.008,r,h,n=18,rot=(0,0,pi/2))
        for i,h in enumerate([.019,.043,.030]):
            a.box(MINT,s*.436,-.019,.017-i*.024,.006,h,.011)
        # Back-facing streaks extend just past the edge of the band.
        for i in range(2):
            y=.050-.056*i
            a.tube(RUST,[(s*.30,y+.029,-.151),(s*.257,y+.018,-.212),
                         (s*.21,y,-.259)],.013-i*.002,n=6)
    # The headband and boom are rigidly attached to the yaw/pitch pivot.
    a.tube(INK,arc(0,-.004,-.02,.36,.322,0,pi,22),.032,n=8)
    a.tube(0x556783,arc(0,-.004,-.054,.352,.316,.39,pi-.39,16),.008,n=5)
    for j in (-1,0,1):
        a.tube(RUST,[(.067*j,.252,-.145),(.058*j,.218,-.196),(.051*j,.169-.031*(j==0),-.249-.02*(j==0))],.016,n=6)
        a.tube(RUST,[(.055*j,.252,.138),(.049*j,.212,.2),(.047*j,.166-.04*(j==0),.245+.035*(j==0))],.014,n=6)
    a.tube(0x293B55,[(.417,-.028,.039),(.419,-.073,.155),(.389,-.11,.228),
                     (.332,-.14,.277),(.215,-.146,.321)],.012,n=7)
    a.ellipsoid(INK,.206,-.145,.325,.061,.035,.033,n=11,rings=6)
    a.ellipsoid(MINT,.178,-.139,.354,.013,.009,.008,n=7,rings=4)

    a=Asset('orangeEyes')
    for s in (-1,1):
        a.ellipsoid(0x372130,s*.125,0,.293,.045,.061,.024,n=12,rings=7)
        a.ellipsoid(0xA55426,s*.125,-.027,.309,.029,.026,.009,n=10,rings=5)
        a.ellipsoid(0x141930,s*.125,.005,.309,.031,.044,.01,n=11,rings=6)
        a.ellipsoid(0xFFFFFF,s*.125-.012,.024,.319,.012,.014,.006,n=8,rings=5)
        a.ellipsoid(CREAM,s*.125+.011,-.015,.318,.006,.006,.004,n=7,rings=4)

    a=Asset('orangeSmile')
    for s in (-1,1):
        a.tube(0x552834,[(0,.009,0),(.014*s,-.009,.001),
                        (.034*s,-.014,.001),(.059*s,-.003,-.005)],.006,n=6)
    a=Asset('orangeJacket')
    a.loft(INK,[(-.225,.113,.133),(-.202,.188,.181),(-.134,.22,.192),
                (.013,.237,.207),(.102,.224,.19),(.167,.188,.156)],n=16)
    a.cyl(0x3C5770,0,-.174,0,.204,.022,n=16)
    a.loft(MINT,[(.105,.227,.205,.004),(.125,.253,.219,.004),
                 (.164,.252,.216,.005),(.192,.208,.181,.005)],n=18)
    # A bandana with a sewn edge, varsity numeral 7 on the back.
    a.tube(MINT,[(-.093,.144,.202),(-.104,.087,.191),(-.126,.018,.188),
                 (-.14,-.046,.176)],.027,n=7)
    a.tube(0xD8FFF2,[(-.116,.001,.215),(-.14,-.01,.204),(-.153,-.014,.191)],.006,n=5)
    a.tube(CREAM,[(.09,.059,-.197),(-.091,.059,-.197),(.012,-.133,-.2)],.02,n=7)
    for s in (-1,1):
        a.tube(0x5E7892,[(s*.132,.091,-.161),(s*.16,.0,-.163),
                        (s*.141,-.135,-.161)],.007,n=5)
    a.ellipsoid(GOLD,.083,.041,.195,.045,.045,.014,n=12,rings=5)
    a.ellipsoid(INK,.083,.032,.208,.016,.011,.004,n=8,rings=4)
    for k in (-1,0,1):
        a.ellipsoid(INK,.083+.014*k,.057-.005*abs(k),.207,.005,.007,.003,n=6,rings=4)

    a=Asset('orangeArm')
    a.ellipsoid(0x263C58,0,-.049,0,.09,.109,.091,n=12,rings=6)
    a.cyl(MINT,0,-.111,0,.081,.034,n=12,rt=.09)
    a.ellipsoid(GINGER,0,-.169,0,.07,.10,.071,n=11,rings=6)
    a.ellipsoid(CREAM,0,-.236,.013,.081,.08,.086,n=12,rings=7)
    a.ellipsoid(0xF58E75,0,-.249,.093,.031,.024,.006,n=8,rings=4)
    a=Asset('orangeFeet')
    for s in (-1,1):
        a.ellipsoid(GINGER,s*.111,-.235,0,.084,.15,.085,n=10,rings=6)
        a.ellipsoid(CREAM,s*.111,-.348,.046,.101,.074,.14,n=13,rings=7)
    a=Asset('orangeTail')
    a.tube(GINGER,[(0,0,0),(.102,-.04,-.068),(.202,-.018,-.09),(.256,.047,-.088),
                   (.281,.112,-.073)],.046,n=8)
    a.bar(RUST,(.253,.036,-.088),(.273,.078,-.079),.049,n=9)
    a.ellipsoid(CREAM,.282,.126,-.072,.047,.073,.049,n=9,rings=6,rot=(.1,0,-.22))


def arena():
    a=Asset('fightGlove')
    shell=('accent',0xF84C35)
    a.loft(shell,[(-.112,.041,.05,.009),(-.104,.067,.079,.006),
                  (-.078,.094,.094,.005),(-.042,.105,.10),
                  (.004,.101,.091,-.003),(.05,.086,.078,-.012),
                  (.073,.072,.067,-.013)],n=14,power=.86)
    a.ellipsoid(shell,-.074,.011,.054,.048,.067,.048,n=12,rings=7,rot=(0,0,.33))
    a.tube(0x681F2C,[(-.051,.049,.07),(-.041,.007,.091),(-.057,-.03,.088)],.004,n=5)
    a.cyl(0x182237,0,.087,-.005,.085,.067,n=14,rt=.078)
    a.cyl(WHITE,0,.112,-.005,.081,.013,n=14)
    a.cyl(shell,0,.06,-.005,.086,.011,n=14)
    a.box(WHITE,0,.083,.079,.056,.018,.006,bevel=.002)
    for s in (-1,1):
        a.tube(WHITE,[(s*.092,-.073,.001),(s*.107,-.039,-.007),(s*.101,-.003,-.014)],
               .005,n=5)
        a.tube(WHITE,[(.04*s,-.023,-.092),(.019*s,-.046,-.1),(0,-.063,-.099)],.006,n=5)

    a=Asset('fightCorner')
    color=('accent',0xF5544D)
    a.cyl(INK,0,.864,0,.06,1.438,n=10)
    a.loft(color,[(.15,.064,.064),(.205,.084,.084),(.286,.084,.084),(.345,.077,.077),
                 (1.314,.077,.077),(1.402,.093,.093),(1.482,.09,.09),(1.527,.076,.076)],n=10,power=.76)
    for y in (.222,.338,1.374,1.492):
        a.cyl(DARK,0,y,0,.098,.034,n=12)
        a.cyl(SILVER,0,y-.022,0,.096,.008,n=12)
    a.cyl(DARK,0,1.538,0,.10,.066,n=12)
    a.cyl(color,0,1.58,0,.102,.027,n=12,rt=.09)
    for j in range(3):
        for side in (-1,1):
            a.bar(CREAM,(0,.987-.14*j,.083),(side*.048,1.034-.14*j,.075),.008,n=5)
    a.box(INK,0,.53,.078,.068,.137,.011,bevel=.004)

    # Box-truss and overhead stadium floodlights are repeatable, instanced
    # units. The room-specific glow is painted once in the browser.
    a=Asset('fightTruss')
    for y in (-.098,.098):
        a.box(STEEL,0,y,0,2,.027,.087)
    for i in range(8):
        s=1 if i%2 else -1
        a.bar(0x556880,(-1+.25*i,s*.088,0),(-.75+.25*i,-s*.088,0),.013,n=5)
    for x in (-.96,.96):
        a.box(0x8998AD,x,0,.055,.044,.215,.021)
    a=Asset('practiceLight')
    a.box(INK,0,0,0,1.1,.213,.141,bevel=.024)
    a.box(0x475A76,0,0,.073,1.024,.173,.042,bevel=.012)
    for j in range(6):
        x=(j-2.5)*.163
        a.box(('glowLight',0xFBFDFF),x,0,.101,.119,.095,.014)

    # Torso and arm pivots are independent so a save can lead with the
    # correct hand while the rule engine owns the goalkeeper's translation.
    a=Asset('practiceKeeper')
    sun=0xFFCB30
    a.loft(sun,[(.288,.121,.077),(.351,.107,.068),(.426,.120,.078),
                (.485,.148,.091),(.524,.144,.086),(.567,.084,.062)],n=14,power=.85)
    a.loft(INK,[(.193,.12,.066),(.255,.132,.084),(.308,.122,.08)],n=12,power=.79)
    a.cyl(INK,0,.56,0,.065,.029,n=12)
    a.box(INK,0,.409,.081,.023,.083,.008)
    a.box(INK,-.012,.447,.082,.037,.014,.006)
    a.box(INK,0,.493,.092,.198,.017,.009)
    a.ellipsoid(0xB8754F,0,.661,.006,.115,.117,.108,n=15,rings=9)
    a.ellipsoid(0x291C29,0,.728,-.008,.118,.072,.11,n=15,rings=7)
    a.cyl(0x222F49,0,.715,0,.115,.024,n=16)
    for s in (-1,1):
        a.bar(INK,(s*.072,.244,0),(s*.145,.151,.025),.059,n=9)
        a.bar(0x36577B,(s*.145,.167,.025),(s*.183,.058,.006),.049,n=9)
        a.bar(sun,(s*.156,.13,.019),(s*.159,.119,.015),.051,n=9)
        a.ellipsoid(DARK,s*.181,.05,.043,.066,.050,.109,n=11,rings=6)
        a.box(MINT,s*.181,.016,.049,.119,.025,.165,bevel=.009)
        a.ellipsoid(0x301C25,s*.045,.665,.103,.012,.016,.01,n=9,rings=5)
        a.ellipsoid(WHITE,s*.045-.003,.67,.111,.004,.005,.004,n=7,rings=4)
        a.bar(0x361D23,(s*.029,.683,.117),(s*.062,.695,.10),.004,n=6)
        a.ellipsoid(0xB8754F,s*.112,.656,.001,.02,.023,.013,n=8,rings=5)
    a=Asset('practiceArm')
    a.bar(sun,(0,0,0),(.131,-.084,.011),.056,n=10)
    a.ellipsoid(sun,.008,0,0,.056,.055,.053,n=9,rings=5)
    a.bar(0xFCB024,(.124,-.083,.012),(.21,-.045,.061),.045,n=10)
    a.bar(INK,(.18,-.057,.042),(.203,-.047,.054),.049,n=10)
    a.ellipsoid(WHITE,.24,-.018,.073,.061,.067,.036,n=11,rings=7)
    a.ellipsoid(0x4ECAB7,.236,-.021,.105,.044,.036,.008,n=9,rings=5)
    for i in range(4):
        a.ellipsoid(WHITE,.2+i*.024,.029,.069,.015,.041-.004*abs(i-1),.024,n=7,rings=5)


def practice_equipment():
    # Origin on the floor beneath the rim. The net and tube are generated
    # from the game's physics dimensions at runtime.
    a=Asset('practiceBoard')
    a.box(0x111E34,0,.09,-1.68,.68,.18,.72,bevel=.035)
    a.box(0x2C405A,0,1.475,-1.68,.18,2.81,.18,bevel=.025)
    a.box(0x163752,0,.775,-1.68,.34,1.55,.37,bevel=.04)
    a.box(0xFF7434,0,1.45,-1.68,.35,.045,.374,bevel=.009)
    for j in range(3):
        a.box(0xC2DCF0,0,1.3-j*.085,-1.49,.175,.038,.016,rot=(0,0,.26))
    for s in (-1,1):
        for h in (2.33,2.98):
            a.bar(STEEL,(s*.065,2.741,-1.68),(s*.55,h,-.736),.053,n=8)
        a.box(0x1D334E,s*.93,2.65,-.68,.077,1.15,.096,bevel=.012)
        a.box(WHITE,s*.886,2.65,-.636,.032,1.099,.016)
        a.box(WHITE,s*.30,2.538,-.627,.036,.389,.023)
        a.box(WHITE,0,2.538+s*.177,-.627,.619,.036,.022)
        a.box(0x1D334E,0,2.65+s*.555,-.68,1.914,.074,.099,bevel=.013)
        a.box(WHITE,0,2.65+s*.523,-.623,1.8,.032,.019)
        a.box(0xFF5B29,s*.708,2.088,-.669,.452,.096,.127,bevel=.025)
        a.box(SILVER,s*.817,2.213,-.628,.034,.034,.03,bevel=.004)
        a.box(SILVER,s*.817,3.087,-.628,.034,.034,.03,bevel=.004)
        a.bar(0xE65320,(s*.067,2.229,-.625),(s*.209,2.321,-.28),.016,n=8)
    a.box(0xED581D,0,2.301,-.49,.211,.077,.33,bevel=.016)
    a.box(0xEE6425,0,2.302,-.62,.244,.178,.041,bevel=.009)
    a=Asset('practiceGoal')
    # Normalised to a 4.8 m opening, scaled only across the goal mouth.
    for s in (-1,1):
        x=s*2.4
        a.bar(0xF1FFF8,(x,.012,0),(x,.916,0),.034,n=12)
        a.bar(0xB5CBD5,(x,.022,0),(x,.022,-.74),.021,n=8)
        a.bar(0xB5CBD5,(x,.894,0),(x,.894,-.30),.019,n=8)
        a.bar(0x7F9AAE,(x,.894,-.30),(x,.018,-.74),.018,n=8)
        a.box(0x224252,x,.032,-.659,.112,.064,.235,bevel=.012)
        for y in (.119,.179):
            a.cyl(0x1CA78A,x,y,0,.035,.027,n=12)
    a.bar(0xF0FFF7,(-2.433,.9,0),(2.433,.9,0),.034,n=12)
    a.bar(0x5B8398,(-2.4,.035,-.74),(2.4,.035,-.74),.016,n=8)


def build():
    fan()
    mascot()
    arena()
    practice_equipment()
