"""Grandstand screening rooms. The shell matches the seat anchors in venue-layout.mjs."""
from math import pi, sin, cos
from forge import Asset

shell=('shell',0x334563)
cloth=('cloth',0x476087)
ink=0x101927
edge=0x60718c
rail=0x253046
light=('glowRail',0x50e5f9)
team=('accent',0x2087ad)


def seat(close):
    a=Asset('clubSeat' if close else 'clubSeatLOD')
    n=16 if close else 8
    # A cast pedestal, floating pan and a tilted shell with a chamfered shoulder.
    a.box(ink,0,.025,0,.79,.05,.56,.02 if close else 0)
    a.loft(rail,[(.043,.303,.173),(.235,.206,.119),(.34,.26,.2)],8,.41)
    a.box(edge,0,.077,.165,.386,.026,.02)
    a.loft(shell,[(.259,.363,.21,-.014),(.327,.489,.33,-.018),(.368,.478,.34,-.018)],n,.38)
    a.loft(cloth,[(.321,.379,.22,-.069),(.38,.451,.288,-.079),(.437,.437,.28,-.071),
                  (.46,.38,.232,-.073)],n,.51)
    a.loft(shell,[(.281,.352,.088,.147),(.48,.471,.12,.206),(.964,.493,.099,.272),
                  (1.2,.46,.086,.284),(1.334,.361,.062,.294),(1.363,.297,.038,.288)],n,.39)
    a.loft(cloth,[(.426,.31,.051,.075),(.63,.405,.084,.094),(1.093,.405,.066,.165),
                  (1.30,.325,.055,.198)],n,.54)
    # Rear side fairings and arm caps. The armrest fits |x| <= 54 cm.
    for side in [-1,1]:
        a.box(rail,side*.474,.465,-.022,.107,.316,.536,.031 if close else 0)
        a.box(shell,side*.475,.65,-.028,.128,.084,.60,.035 if close else 0)
        a.box(light,side*.474,.621,-.329,.079,.019,.007)
        a.box(team,side*.381,.869,.337,.104,.635,.032,.012 if close else 0,
              rot=(.057,0,side*.073))
        a.box(light,side*.403,1.153,.364,.032,.238,.014,
              rot=(0,0,side*.28))
        a.box(ink,side*.375,.814,.36,.026,.207,.022,rot=(.037,0,side*.10))
    # Precision-fit plaque for the live seat label. No text in the geometry.
    a.box(ink,0,1.1,.363,.441,.192,.032,.014 if close else 0)
    a.box(rail,0,.78,.346,.664,.232,.04,.018 if close else 0)
    a.box(light,0,.707,.367,.396,.014,.012)
    if not close:
        return
    a.box(cloth,0,1.17,.095,.59,.169,.09,.043,2,rot=(.11,0,0))
    a.box(ink,0,.355,-.336,.511,.026,.019,.008)
    for i in range(-3,4):
        a.box(ink,i*.059,.808,.368,.031,.067,.008,rot=(0,0,-.34))
    for side in (-1,1):
        a.loft(cloth,[(.47,.055,.058,.075,.353*side),(.61,.094,.097,.05,.369*side),
                      (.94,.079,.084,.121,.376*side),(1.148,.049,.042,.166,.36*side)],8,.82)
        a.box(team,side*.511,.474,-.104,.036,.15,.279,.015,rot=(.17,0,0))
        a.cyl(ink,side*.475,.693,-.215,.049,.005,14)
        a.cyl(edge,side*.475,.696,-.215,.043,.002,14)
        a.cyl(ink,side*.475,.698,-.215,.037,.003,14)
        a.bar(edge,(side*.40,.427,.176),(side*.36,1.01,.187),.009,5)


def wall():
    a=Asset('luminousFin')
    # A recessed sloping blade with a stack of louvers below the diffuser.
    a.box(ink,0,0,0,.49,3.65,.21,.065,1)
    a.box(rail,0,0,.107,.324,3.51,.034)
    a.box(light,0,.286,.13,.072,2.61,.022)
    for j in range(3):
        a.box(edge,0,-1.246-j*.137,.137,.247,.044,.05,rot=(-.38,0,0))
    a.box(team,0,1.70,.122,.24,.033,.03)
    b=Asset('aisleLamp')
    b.box(rail,0,.075,0,.80,.15,.098,.029,1)
    b.box(ink,0,.079,.048,.67,.077,.032)
    b.box(light,0,.079,.068,.584,.029,.006)
    for t in (-1,1):
        b.box(edge,t*.365,.076,.048,.024,.078,.015)
    # Short bridge truss. A positive x span of one unit is stretched to the venue.
    tr=Asset('roofFrame')
    for y in (-.163,.163):
        tr.box(rail,0,y,0,1,.075,.21)
        tr.box(edge,0,y,.106,1,.02,.014)
    for i in range(8):
        # Shear the brace across the bay so scaling preserves the joints.
        x=(i-4)*.125
        x1=x+.125
        y=.131 if i%2 else -.131
        verts=[]
        for z in (-.058,.058):
            for u,h in ((x,y),(x1,-y)):
                for s in (-.009,.009):
                    verts.append((u+s,h,z))
        tr.mesh(rail,verts,[(0,2,3,1),(4,5,7,6),(0,1,5,4),(2,6,7,3),
                             (0,4,6,2),(1,3,7,5)] if y<0 else
                [(1,3,2,0),(6,7,5,4),(4,5,1,0),(3,7,6,2),(2,6,4,0),(5,7,3,1)])
    t=Asset('rigSpot')
    t.cyl(ink,0,-.134,0,.201,.267,10,.157)
    t.cyl(edge,0,-.255,0,.215,.061,10)
    t.cyl(('glowDiffuser',0xfff4d9),0,-.288,0,.168,.027,10)
    t.box(rail,0,-.039,0,.507,.08,.177)
    # A flush exit door fits the original inactive back-wall clearance.
    door=Asset('doubleDoor')
    door.box(ink,0,1.59,0,3.29,3.18,.18,.077)
    for sign in (-1,1):
        door.box(rail,sign*.704,1.43,.113,1.387,2.86,.065,.026)
        door.box(ink,sign*.782,1.773,.149,.982,.69,.026)
        door.box(0x435373,sign*.782,1.773,.165,.88,.59,.017)
        door.box(edge,sign*.178,1.084,.174,.049,.41,.057)
        door.box(light,sign*1.53,1.52,.101,.039,2.96,.053)
    door.box(light,0,3.033,.119,2.997,.037,.044)


def build():
    seat(True)
    seat(False)
    wall()
