"""Original fixtures for the nine rooms. Feet at y=0, front towards +Z.

The on-screen hit boxes, approach positions and sitting heights are defined in
dist/plaza-rooms.js. Keep these contact surfaces at the indicated heights.
"""
from math import atan2, cos, sin, pi, tau
from itertools import combinations
from mathutils import Vector
from forge import Asset

INK = 0x0F1827
GUN = 0x2B394C
EDGE = 0x6C7C90
BRASS = 0xD49A55
BONE = 0xF5ECD9
ACCENT = ('accent', 0x35CAB6)
RIM = ('glowTrim', 0x72ECDC)


def locker():
    obj = Asset('playerLocker')
    obj.box(GUN, 0, 1.23, 0, 1.10, 2.46, .38, .026)
    obj.box(INK, 0, 1.25, .18, 1.018, 2.30, .045)
    obj.box(ACCENT, 0, 1.25, .207, .966, 2.246, .049, .013)
    obj.box(INK, -.315, 1.19, .236, .142, .368, .018)
    obj.box(EDGE, -.326, 1.185, .25, .044, .24, .039)
    obj.box(RIM, -.308, 1.314, .249, .079, .022, .018)
    for y in (.28, .36, 1.94, 2.02, 2.1):
        obj.box(INK, 0, y, .237, .522, .035, .016)
    obj.box(RIM, 0, 2.413, .19, .72, .026, .023)


def bar():
    # Seat pan touches the sitting avatar at y=.785.
    obj = Asset('counterStool')
    obj.loft(INK, [(0, .288, .288), (.026, .317, .317),
                   (.057, .284, .284), (.116, .091, .091)], n=16)
    obj.cyl(BRASS, 0, .077, 0, .209, .027, 16, .14)
    obj.cyl(GUN, 0, .364, 0, .069, .553, 12, .061)
    obj.cyl(BRASS, 0, .578, 0, .088, .105, 12, .093)
    # Projecting foot rail, kept inside the stool's original circular footprint.
    obj.tube(BRASS, [(-.043, .32, .009), (-.154, .269, .176),
                    (-.134, .251, .218), (.134, .251, .218),
                    (.154, .269, .176), (.043, .32, .009)], .017, 6)
    obj.cyl(INK, 0, .633, 0, .163, .079, 16, .297)
    obj.cyl(BRASS, 0, .675, 0, .304, .026, 16)
    obj.loft(ACCENT, [(.688, .302, .302), (.712, .328, .328),
                      (.758, .322, .322), (.785, .285, .285)], n=16)
    # One small mesh reused across both rows of the illuminated display.
    obj = Asset('barBottle')
    obj.loft(ACCENT, [(0, .075, .075), (.018, .092, .092),
                      (.261, .092, .092), (.31, .044, .044),
                      (.413, .039, .039)], n=8)
    obj.cyl(BRASS, 0, .415, 0, .046, .036, 8)
    obj.cyl(('paper', BONE), 0, .157, 0, .095, .129, 8)
    obj.box(INK, 0, .156, .095, .059, .063, .005, rot=(0,0,pi/4))


def jersey():
    obj = Asset('shopKit')
    # An A-line hem, tailored short sleeves and a recessed V at the collar.
    outline = [(-.37,0), (.37,0), (.34,.703), (.557,.594),
               (.657,.917), (.376,1.078), (.152,1.145),
               (0,1.005), (-.152,1.145), (-.376,1.078),
               (-.657,.917), (-.557,.594), (-.34,.703)]
    n = len(outline)
    verts = [(x, y, z) for z in (-.052, .052) for x,y in outline]
    faces = [list(reversed(range(n))), list(range(n,2*n))]
    faces.extend((j, (j+1)%n, n+(j+1)%n, n+j) for j in range(n))
    obj.mesh(ACCENT, verts, faces)
    for s in (-1,1):
        obj.box(BONE, s*.57,.774,.002,.055,.334,.112, rot=(0,0,-s*.304))
        obj.box(BONE, s*.078,1.076,.058,.232,.046,.018, rot=(0,0,s*.738))
        obj.box(BONE, s*.306,1.068,.055,.231,.024,.016, rot=(0,0,-s*.32))
        obj.box(INK, s*.326,.374,.056,.023,.661,.016, rot=(0,0,s*.029))
    obj.box(BONE, 0,.044,.054,.731,.019,.015)
    obj.box(BONE, .189,.895,.058,.079,.088,.012)
    obj.box(INK, .189,.902,.066,.057,.043,.009)


def trophy():
    obj = Asset('championCup')
    trophy = ('metal', 0xFBB840)
    lustre = ('edge', 0xFFE690)
    obj.loft(INK, [(0,.285,.225),(.022,.302,.235),(.104,.28,.215),
                   (.131,.229,.184)], 12, .56)
    obj.box(trophy, 0,.071,.222,.256,.065,.023)
    obj.cyl(lustre, 0,.143,0,.217,.032,16,.198)
    obj.loft(trophy, [(.153,.191,.191),(.204,.164,.164),(.232,.087,.087),
                      (.432,.081,.081),(.489,.162,.162),
                      (.563,.235,.235),(.695,.299,.299),
                      (.92,.335,.335),(1.009,.365,.365)], 16)
    obj.cyl(lustre,0,.36,0,.096,.033,16)
    obj.cyl(lustre,0,.522,0,.205,.037,16,.229)
    obj.cyl(lustre,0,1.012,0,.373,.033,16)
    obj.cyl(('inside',0xA4611A),0,1.029,0,.33,.006,16)
    for s in (-1,1):
        path = [(.31,.935),(.477,.99),(.535,.963),(.549,.886),
                (.478,.752),(.377,.673),(.261,.621)]
        obj.tube(trophy, [(s*x,y,0) for x,y in path], .033, 6)
    # Five-point heraldic star laid onto a raised medallion.
    obj.cyl(BRASS,0,.773,.313,.148,.035,12,rot=(pi/2+.166,0,0))
    star=[]
    for i in range(10):
        a = pi/2+i*pi/5
        r = .126 if not i%2 else .061
        star.append((cos(a)*r,.773+sin(a)*r,.334+.167*sin(a)*r))
    obj.mesh(BONE, star, [list(range(10))])


def lounge():
    obj = Asset('clubSofa')
    # Modules align side by side with a 1.02 m pitch. Cushion top y=.65.
    wine = ('leather',0x8B2D47)
    plush = ('cushion',0xBE415B)
    obj.box(INK, 0,.089,-.03,.942,.174,1.208,.043)
    obj.box(BRASS, 0,.155,-.019,.974,.038,1.26,.014)
    obj.box(wine, 0,.293,-.015,1.018,.255,1.314,.052)
    obj.box(plush, 0,.536,.146,1.004,.228,1.044,.077,2)
    obj.box(wine, 0,.929,-.513,1.012,1.116,.304,.08,2,rot=(-.066,0,0))
    obj.box(plush, 0,1.019,-.317,.98,.852,.243,.095,2,rot=(-.131,0,0))
    for x in (-.245,.245):
        obj.ellipsoid(wine,x,1.088,-.201,.029,.029,.016,6,4)
    obj.box(BRASS,0,.413,.641,.902,.016,.024)
    # Inlaid walnut table top y=.53; coasters are added at actual cup centres.
    obj = Asset('clubTable')
    obj.box(INK,0,.051,0,2.174,.102,.856,.037)
    obj.box(BRASS,0,.109,0,2.106,.032,.826,.015)
    obj.box(0x593035,0,.279,0,2.012,.315,.753,.052)
    obj.box(BRASS,0,.442,0,2.711,.044,1.207,.018)
    obj.box(0xA96848,0,.489,0,2.76,.082,1.27,.036,2)
    for s in (-1,1):
        obj.box(0xEAB475,0,.532,.55*s,2.599,.005,.015)
        obj.box(0xEAB475,1.294*s,.532,0,.015,.005,1.102)


def rig():
    obj = Asset('simSeat')
    # The pivot is under the pedestal. Front towards +Z. Seat pan y=.69.
    obj.cyl(INK,0,.136,0,.079,.183,10)
    for j in range(5):
        t=tau*j/5
        u,v=sin(t),cos(t)
        obj.bar(GUN,(u*.043,.175,v*.043),(u*.321,.086,v*.321),.037,5)
        obj.cyl(INK,.324*u,.062,.324*v,.06,.082,7,rot=(0,t,pi/2))
    obj.cyl(EDGE,0,.394,0,.053,.412,10)
    obj.cyl(INK,0,.533,0,.182,.103,10,.285)
    obj.box(GUN,0,.621,0,.753,.138,.741,.064)
    obj.box(INK,0,.674,0,.663,.032,.699,.013)
    obj.loft(INK, [(.543,.277,.061,-.262),(.871,.301,.096,-.302),
                  (1.283,.389,.09,-.383),(1.38,.316,.083,-.409),
                  (1.578,.221,.078,-.469),(1.637,.166,.066,-.483)],12,.48)
    obj.box(GUN,0,1.27,-.47,.315,.42,.059,.029,rot=(-.22,0,0))
    for s in (-1,1):
        obj.bar(GUN,(s*.329,.604,-.195),(s*.369,.844,-.054),.028)
        obj.box(GUN,s*.363,.841,.022,.09,.059,.364,.024)
        obj.box(ACCENT,s*.367,.624,.027,.032,.077,.536,.015)
        obj.tube(ACCENT,[(s*.244,.685,-.265),(s*.251,.975,-.299),
                          (s*.343,1.251,-.373),(s*.18,1.569,-.455)],.039,5)
        obj.bar(RIM,(s*.223,1.261,-.477),(s*.013,1.103,-.479),.019,5)
        obj.box(ACCENT,s*.14,1.406,-.483,.113,.056,.037,.012)
    obj.box(GUN,0,1.519,-.357,.332,.125,.097,.036)


def studio():
    obj = Asset('softbox')
    obj.cyl(GUN,0,1.162,0,.032,1.84,8)
    for j in range(3):
        u,v = sin(j*tau/3),cos(j*tau/3)
        obj.bar(EDGE,(0,.543,0),(.32*u,.024,.32*v),.021,6)
        obj.bar(GUN,(0,.206,0),(.233*u,.167,.233*v),.013,5)
    obj.cyl(BRASS,0,1.684,0,.048,.096,8)
    obj.cyl(INK,0,2.14,0,.126,.326,8,.426,rot=(pi/2,0,0))
    obj.cyl(EDGE,0,2.14,.177,.432,.061,8,rot=(pi/2,0,0))
    obj.cyl(('glowPanel',0xFFF1DF),0,2.14,.21,.388,.015,8,rot=(pi/2,0,0))


def kiosk():
    # The miniatures share one plinth. The central one is also walkable.
    obj = Asset('plazaPodium')
    obj.box(INK,0,.016,0,3.109,.091,1.975,.039)
    obj.box(RIM,0,.051,0,3.035,.054,1.906,.024)
    obj.box(('deck',GUN),0,.089,0,2.926,.062,1.802,.03)
    for s in (-1,1):
        obj.box(ACCENT,s*1.322,.119,.754,.196,.008,.041)


def miniatures():
    # The map shows both balls at once at less than 32 px across. Use a
    # truncated icosahedron and a short latitude grid rather than full seams.
    obj = Asset('mapSoccer')
    phi = (1 + 5**.5)*.5
    pts = [Vector(p).normalized() for x in (-1,1) for y in (-phi,phi)
           for p in ((x,y,0),(0,x,y),(y,0,x))]
    def patch(c,poly):
        axis = sum(poly, Vector()).normalized()
        ex = axis.cross(poly[0]).normalized()
        ey = axis.cross(ex)
        poly.sort(key=lambda p: atan2(p.dot(ey),p.dot(ex)))
        obj.mesh(c,poly,[list(range(len(poly)))])
    def trim(p,q):
        return p.lerp(q,1/3).normalized()
    for p in pts:
        patch(INK, [trim(p,q) for q in pts if p!=q and p.dot(q)>.4])
    for a,b,c in combinations(pts,3):
        if min(a.dot(b),b.dot(c),c.dot(a))>.4:
            patch(0xF6FAFF,[trim(i,j) for i,j in ((a,b),(b,a),(b,c),(c,b),(c,a),(a,c))])
    obj = Asset('mapBasket')
    obj.ellipsoid(0xF87825,0,0,0,1,1,1,n=12,rings=8)
    for axis in (0,1):
        path=[]
        for j in range(12):
            a=tau*j/12
            x,y=cos(a)*.998,sin(a)*.998
            path.append((x,y,0) if not axis else (x,0,y))
        obj.tube(INK,path,.04,n=3,closed=True)


def build():
    miniatures()
    kiosk()
    locker()
    bar()
    jersey()
    trophy()
    lounge()
    rig()
    studio()
