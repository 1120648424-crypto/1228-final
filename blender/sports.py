"""Editable fixtures and match props. Metres, Y up; front side faces +Z."""
from itertools import combinations
from math import atan2, cos, pi, sin, sqrt
from mathutils import Vector
from forge import Asset


def soccer():
    # Truncate each edge of an icosahedron at thirds. The 12 vertex caps and
    # 20 triangular faces become the pentagons and hexagons of a match ball.
    a = Asset("matchBall")
    phi = (1 + sqrt(5)) / 2
    points = [Vector(p).normalized() for u in (-1, 1) for v in (-phi, phi)
              for p in [(u, v, 0), (0, u, v), (v, 0, u)]]
    near = [[q for q in points if .4 < p.dot(q) < .5] for p in points]
    def panel(poly, color, trim):
        mid = sum(poly, Vector()).normalized()
        side = mid.cross(poly[0]).normalized()
        tangent = side.cross(mid)
        poly.sort(key=lambda v: atan2(v.dot(side), v.dot(tangent)))
        edge = [u.lerp(v, i/3).normalized() for u,v in zip(poly, poly[1:]+poly[:1])
                for i in range(3)]
        n = len(edge)
        inner = [mid.lerp(p,.57).normalized() for p in edge]
        outer = [mid.lerp(p,.968).normalized() for p in edge]
        seam = [p*.986 for p in edge]
        faces = [(0,i+1,(i+1)%n+1) for i in range(n)]
        rim = [(i,i+n,(i+1)%n+n,(i+1)%n) for i in range(n)]
        faces.extend(tuple(j+1 for j in f) for f in rim)
        a.mesh(color,[mid]+inner+outer,faces,smooth=True)
        a.mesh(trim,outer+seam,rim,smooth=True)
    for p, edges in zip(points, near):
        panel([p.lerp(q,1/3) for q in edges], 0x112442,0x45B6D2)
    for i,j,k in combinations(range(12),3):
        u,v,w = points[i],points[j],points[k]
        if v in near[i] and w in near[j] and u in near[k]:
            panel([s.lerp(t,d) for s,t in [(u,v),(v,w),(w,u)] for d in [1/3,2/3]],
                  0xF6FAFF,0x8596AC)


def basketball():
    # Intersect four leather panels with two winding channels per hemisphere.
    # Build the black channels into the shell so they cannot detach on a spin.
    a = Asset("hoopsBall")
    half=.029
    stops=[-pi/2+.021,-.64-half,-.64+half,-half,half,.64-half,.64+half,pi/2-.021]
    strips=list(zip(stops,stops[1:]))
    def point(u,v,r):
        # Weave the seam around the sides without pinching the leather panels.
        # Displace the two edges of each channel together. This keeps the
        # equator legible where the bending function would compress its width.
        centre = min((-.64,0,.64),key=lambda t:abs(v-t))
        wave = centre if abs(v-centre)<half+.0001 else v
        lat = v + .29*sin(wave*2)*cos(2*u)
        return (r*cos(lat)*sin(u),r*sin(lat),r*cos(lat)*cos(u))
    for side in [0,pi]:
        for i,(v0,v1) in enumerate(strips,1):
            seam = i%2 == 0
            nv = 1 if seam else 5
            for u0,u1,nu,cross in [(-.034,.034,1,True),(.034,pi-.034,18,False)]:
                vert = []
                for v in range(nv+1):
                    for u in range(nu+1):
                        r = .993 if u in (0,nu) or v in (0,nv) else 1
                        vert.append(point(side+u0+(u1-u0)*u/nu,v0+(v1-v0)*v/nv,r))
                faces = [(j,j+1,j+nu+2,j+nu+1) for j in range(nv*(nu+1)) if j%(nu+1)!=nu]
                c = 0x211623 if seam or cross else [0xED711F,0xDE541D,0xF37B22,0xE45E1C][i//2]
                a.mesh(c,vert,faces,smooth=True)
            # Fan the two small polar caps into the same boundary vertices.
            if i in (1,7):
                cap = [(0,-1 if i==1 else 1,0)]
                cap += [point(side+u,v0 if i==1 else v1,.993)
                        for u in [-.034]+[.034+(pi-.068)*j/18 for j in range(19)]]
                faces = [(0,k+2,k+1) if i==1 else (0,k+1,k+2) for k in range(19)]
                a.mesh(c,cap,faces,smooth=True)


def trainer():
    a = Asset("hoopsTrainer")
    ink = 0x101D33
    knit = ("knit",0xEDF4FB)
    team = ("team",0x175BD7)
    trace = ("trim",0x54DEFB)
    # Ankle pivot is the point solved by hoops-athlete.js. The underside, heel
    # and toe align with the rocking contact calculation in the animation.
    a.loft(ink,[(-.089,.073,.149,.058),(-.075,.083,.165,.057),
                (-.056,.085,.165,.057)],12,.68)
    a.loft(0xF6FCFF,[(-.075,.084,.164,.057),(-.052,.086,.171,.058),
                      (-.035,.084,.162,.056)],12,.70)
    a.loft(knit,[(-.043,.081,.166,.057),(-.008,.077,.157,.052),
                 (.013,.071,.132,.028),(.047,.068,.094,.002),
                 (.077,.064,.081,-.012),(.087,.055,.068,-.013)],12,.74)
    a.loft(team,[(.06,.068,.088,-.012),(.079,.066,.083,-.012)],12,.77)
    a.box(ink,0,.038,.091,.077,.016,.122,.007,rot=(.59,0,0))
    for i in range(3):
        a.bar(0xEFF4FC,(-.045,.071-i*.016,.068+i*.023),
              (.045,.071-i*.016,.068+i*.023),.005,5)
    for s in (-1,1):
        a.bar(team,(s*.078,-.031,.124),(s*.076,.019,-.036),.013,5)
        a.bar(trace,(s*.08,-.012,.084),(s*.071,.028,-.018),.007,5)
        a.bar(trace,(s*.085,-.062,.079),(s*.083,-.061,.129),.007,5)
    a.box(team,0,.003,-.097,.073,.093,.021,.006)
    a.box(trace,0,.061,-.096,.032,.056,.019,.004)


def hoop_support():
    a = Asset("basketFrame")
    # Ground origin at z=-10.42. Front of the glass faces +Z.
    ink, steel, edge = 0x0C1D33,0x324963,0xACC2D8
    blue, ice, red = 0x164281,0x53DFF6,0xF95B29
    a.box(ink,0,.105,-.28,1.16,.21,1.50,.058)
    a.box(steel,0,.215,-.31,1.04,.064,1.32,.021)
    a.box(blue,0,.361,-.42,.945,.275,1.02,.042)
    a.box(ink,0,.947,.084,.636,1.83,.43,.061)
    a.box(blue,0,1.018,.296,.61,1.73,.17,.038)
    a.box(ice,0,1.775,.387,.53,.039,.015)
    a.box(ice,0,.271,.387,.53,.028,.015)
    for i in range(3):
        a.box(0xE7F3FF if i<2 else ice,(i-1)*.098,1.15,.39,.056,.229,.014,rot=(0,0,-.33))
    for s in (-1,1):
        a.box(ink,s*.242,1.01,.39,.024,1.24,.013)
        a.box(steel,s*.172,2.28,.086,.125,1.57,.20,.018,rot=(.13,0,0))
        a.bar(steel,(s*.165,2.43,.122),(s*.534,3.57,1.67),.06)
        a.bar(edge,(s*.166,2.48,.131),(s*.481,3.02,1.66),.042)
        a.bar(ink,(s*.18,3.027,.18),(s*.53,3.582,1.653),.061)
        a.box(ink,s*.526,3.30,1.663,.061,.712,.07,.009)
        a.box(0xEAF6FF,s*.90,3.3,1.72,.046,1.061,.078,.01)
        a.box(0xEAF6FF,s*.302,3.279,1.755,.032,.457,.016)
        a.box(0xEAF6FF,0,3.279+s*.215,1.755,.636,.031,.016)
        a.box(0xF4FCFF,0,3.3+s*.518,1.72,1.846,.05,.078,.008)
        a.box(blue,s*.665,2.762,1.722,.519,.084,.112,.016)
        for h in (3.04,3.57):
            a.bar(edge,(s*.53,h,1.65),(s*.53,h,1.769),.025)
        a.bar(red,(s*.066,2.936,1.77),(s*.127,3.043,1.856),.013,6)
    a.box(red,0,3.002,1.777,.246,.179,.045,.015)
    a.box(red,0,3.035,1.804,.24,.045,.11,.008)


def football_goal():
    a = Asset('goalPost')
    white, ash, ink = 0xF6FDFF,0xB6D3DE,0x183044
    for s in (-1,1):
        x = s*2.5
        a.bar(white,(x,.004,0),(x,2.35,0),.046,12)
        a.bar(ash,(x,2.35,0),(x,2.35,-.84),.026)
        a.bar(ash,(x,2.35,-.84),(x,.026,-1.20),.024)
        a.bar(ash,(x,.026,-1.20),(x,.026,0),.026)
        a.bar(white,(x,2.012,-.008),(x,2.35,-.35),.022)
        a.box(ink,x,.034,-1.176,.213,.068,.238,.018)
        a.box(ash,x,.087,-1.176,.13,.045,.165,.011)
        a.cyl(ink,x,.046,0,.063,.087,10)
        a.cyl(0x55E0D2,x,.105,0,.049,.028,10)
        a.ellipsoid(white,x,2.35,0,.051,.051,.052,8,5)
    a.bar(white,(-2.50,2.35,0),(2.50,2.35,0),.049,12)
    a.bar(ash,(-2.5,.026,-1.20),(2.5,.026,-1.20),.022)


def corner_flag():
    a = Asset('cornerFlag')
    a.cyl(0x162A40,0,.045,0,.079,.09,8,.043)
    a.bar(0xF6EBD0,(0,.06,0),(.019,1.12,.019),.015,7)
    a.cyl(0xE85D25,.019,1.12,.019,.022,.036,8)
    # Two-sided rippling cloth. Reversing its winding also reverses normals,
    # so the same pennant can face either goal under directional light.
    def point(i,j):
        k=i/8
        return (.019+.334*k,1.103-.039*k-.114*j+.018*sin(5*k),
                .019+.038*sin(8.7*k)+.007*j*k)
    for i in range(8):
        for j in range(2):
            col=0xFFD447 if (i//4+j)%2 else 0xF04B16
            verts = [point(i,j),point(i+1,j),point(i+1,j+1),point(i,j+1)]
            a.mesh(col,verts+verts,[(0,1,2,3),(7,6,5,4)])


def fan(cheer=False):
    # Fan rigs are viewed from courtside only. Use angular cross sections for
    # silhouettes, recessed faces and solid shoulders instead of many spheres.
    a = Asset("fanUp" if cheer else "fanSeated")
    jersey = ("shirt",0x3768B0)
    skin = ("face",0xB77955)
    hair = ("hair",0x161625)
    collar = ("trim",0xCCD6EB)
    def front(c,pts):
        area = sum(x*y2-x2*y for (x,y,_),(x2,y2,_) in zip(pts,pts[1:]+pts[:1]))
        a.mesh(c,pts,[list(range(len(pts))) if area>0 else list(reversed(range(len(pts))))])
    # Symmetric sections close the silhouette on either side. Their backs
    # face the stepped tribune and are never visible to the match camera.
    def shoulder(c,sections,cap=False):
        pts,faces=[],[]
        for y,rx,rz,cz in sections:
            i=len(pts)
            pts.extend([(u*rx,y,cz+v*rz) for u,v in
                        [(-1,-.12),(-.64,.93),(.64,.93),(1,-.12)]])
            if i:
                faces.extend((j-4,j-3,j+1,j) for j in range(i,i+3))
        if cap:faces.extend([(i,i+1,i+2,i+3)])
        a.mesh(c,pts,faces,smooth=True)
    shoulder(jersey,[(.24,.193,.119,.017),(.71,.248,.129,.016),(.80,.104,.088,.019)],True)
    shoulder(skin,[(.796,.077,.088,.045),(.955,.143,.134,.049),(1.05,.129,.103,.042)])
    a.loft(hair,[(.985,.15,.149,.042),(1.09,.147,.138,.037),(1.156,0,0,.021)],
           n=6,power=.71,caps=False)
    front(hair,[(-.118,.972,.159),(-.024,.999,.185),(.104,.969,.162),
                (.105,1.04,.171),(-.112,1.04,.171)])
    front(collar,[(-.111,.78,.127),(0,.719,.16),(.111,.78,.127),(0,.692,.162)])
    for s in (-1,1):
        front(0x11203B,[(s*.037,.936,.172),(s*.067,.936,.172),(s*.067,.903,.159),(s*.037,.903,.159)])
        front(0x182642,[(s*.004,.041,.263),(s*.172,.041,.259),(s*.173,.272,.165),(s*.008,.292,.172)])
        if cheer:
            front(jersey,[(s*.169,.73,.057),(s*.231,.676,.074),(s*.304,.923,.106),(s*.227,.948,.088)])
            front(skin,[(s*.231,.91,.097),(s*.296,.903,.112),(s*.256,1.221,.11),(s*.192,1.237,.14)])
        else:
            front(jersey,[(s*.168,.723,.081),(s*.242,.681,.057),(s*.272,.475,.151),(s*.193,.45,.172)])
            front(skin,[(s*.192,.477,.176),(s*.272,.486,.15),(s*.183,.294,.184),(s*.135,.336,.188)])
    if cheer:
        a.box(collar,0,1.222,.147,.567,.085,.043)
        front(jersey,[(-.128,1.193,.171),(.128,1.193,.171),(.128,1.248,.171),(-.128,1.248,.171)])


def build():
    soccer()
    basketball()
    trainer()
    hoop_support()
    football_goal()
    corner_flag()
    fan()
    fan(True)
