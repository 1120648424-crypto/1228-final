import {displayFloor} from './venue-art.js';
import * as THREE from './vendor/three.js';
import {hoop} from './basketball.mjs';
import {rowFloorStart} from './venue-layout.mjs';

export const VENUE_FINISHES = {
  esports: {
    theme:'esports', wordmark:'E-SPORTS', shell:0x26364e, cloth:0x496786,
    backdrop:0x0b1020, fog:0x0e172c, fogDensity:.0115,
    sky:0xe1eaff, ground:0x413852, keyLight:0xffecdf,
    floor:0x141c29, tiers:0x20293e, wall:0x242c43, pier:0x20273a, accentPier:0x394464,
    leftWallLight:0x75c8ff, rightWallLight:0xb499ff,
    leftScreenLight:0xa3e1ff, rightScreenLight:0xd1c1ff,
    leftAisle:0x75c8ff, rightAisle:0xb298ff, rowMarker:0xffd59c,
    metal:0xb4a18a, cove:0xffae62, soffit:0x49516d,
  },
  football: {
    theme:'football', wordmark:'FOOTBALL', shell:0x193637, cloth:0x357862,
    backdrop:0x0d191f, fog:0x122528, fogDensity:.0115,
    sky:0xe3f2ff, ground:0x415044, keyLight:0xfff2d8,
    floor:0x1a2727, tiers:0x1d3131, wall:0x1e3433, pier:0x213638, accentPier:0x2b4342,
    leftWallLight:0x64e8bf, rightWallLight:0xdeec9f,
    leftScreenLight:0x92ffdb, rightScreenLight:0xe6f6c2,
    leftAisle:0x64d8ac, rightAisle:0xd3e69e, rowMarker:0xffdda8,
    metal:0xbbad8b, cove:0xffb76d, soffit:0x455947,
  },
  basketball: {
    theme:'basketball', wordmark:'BASKETBALL', shell:0x473133, cloth:0x985b46,
    backdrop:0x1d171e, fog:0x241b22, fogDensity:.0108,
    sky:0xffefdf, ground:0x48404a, keyLight:0xffe6c5,
    floor:0x2e2021, tiers:0x31272c, wall:0x35272b, pier:0x392a2c, accentPier:0x644135,
    leftWallLight:0xffbc70, rightWallLight:0xff8362,
    leftScreenLight:0xffda98, rightScreenLight:0xffaf84,
    leftAisle:0xffb561, rightAisle:0xfc8254, rowMarker:0xffe3bc,
    metal:0xc69771, cove:0xffae62, soffit:0x724734,
  },
};

const cube = new THREE.BoxGeometry();
const matte = color => new THREE.MeshStandardMaterial({color, roughness: .88});
const lit = color => new THREE.MeshBasicMaterial({color});

function box(group, material, x, y, z, width, height, depth) {
  const mesh = new THREE.Mesh(cube, material);
  mesh.position.set(x, y, z);
  mesh.scale.set(width, height, depth);
  group.add(mesh);
  return mesh;
}

function floorLine(group, material, x, z, width, depth) {
  box(group, material, x, .012, z, width, .01, depth);
}

function floorBorder(group, material, x, z, width, depth, thickness) {
  for (const side of [-1, 1]) {
    floorLine(group, material, x + side * width / 2, z, thickness, depth + thickness);
    floorLine(group, material, x, z + side * depth / 2, width, thickness);
  }
}

function floorArc(group, material, x, z, radius, thickness, start = 0, sweep = 2 * Math.PI) {
  const arc = new THREE.Mesh(new THREE.RingGeometry(radius - thickness, radius, 48, 1, start, sweep), material);
  arc.rotation.x = -Math.PI / 2;
  arc.position.set(x, .014, z);
  group.add(arc);
}

function buildFootball(group, room, {front, depth, mid, equipment}) {
  const turf = [matte(0x2e6c46), matte(0x34794d)];
  const paint = matte(0xf3f5e9);
  const width = room.width - 2.2;
  const stripeDepth = depth / 8;
  for (let stripe = 0; stripe < 8; stripe++) {
    box(group, turf[stripe % 2], 0, -.012, front + (stripe + .5) * stripeDepth, width, .028, stripeDepth);
  }
  floorBorder(group, paint, 0, mid, width - .44, depth - .44, .06);
  floorLine(group, paint, 0, mid, width - .44, .06);
  floorArc(group, paint, 0, mid, depth * .14, .06);
  const boxDepth = depth * .21;
  const boxWidth = width * .5;
  for (const side of [-1, 1]) {
    floorLine(group, paint, side * boxWidth / 2, front + .22 + boxDepth / 2, .06, boxDepth);
  }
  floorLine(group, paint, 0, front + .22 + boxDepth, boxWidth + .06, .06);

  if(!equipment)return;
  // The pocket is deep enough for a whole ball between the line and back net.
  const goalWidth = Math.min(room.screenWidth * .48, 4.8);
  const frame = lit(0xe2f2f4), net = matte(0x659888);
  const goalZ = room.screenZ + .86, rear=room.screenZ+.12;
  box(group, matte(0x122922), 0, .48, rear-.05, goalWidth + .36, .95, .055);
  box(group, frame, 0, .9, goalZ, goalWidth + .064, .061, .064);
  for (const side of [-1, 1]){
    const x=side*goalWidth/2;
    box(group, frame, x, .45, goalZ, .064, .9, .064);
    for(const h of [.035,.89])box(group,frame,x,h,(rear+goalZ)/2,.036,.032,goalZ-rear);
    for(let i=0;i<6;i++)box(group,net,x,.455,rear+i*.125,.011,.87,.011);
    for(let i=1;i<8;i++)box(group,net,x,i*.11,(rear+goalZ)/2,.01,.01,goalZ-rear);
  }
  for (let i=1;i<32;i++) {
    const x=(i/32-.5)*goalWidth;
    box(group,net,x,.45,rear,.009,.87,.009);
    box(group,net,x,.89,(rear+goalZ)/2,.009,.009,goalZ-rear);
  }
  for(let i=1;i<8;i++)box(group,net,0,i*.11,rear,goalWidth,.009,.009);
  for(let i=0;i<6;i++)box(group,net,0,.89,rear+i*.125,goalWidth,.009,.009);
  floorLine(group,paint,0,goalZ,goalWidth,.04);
  floorArc(group,paint,0,room.screenZ+3.66,.084,.083);

  const boards = [matte(0x1f4140), matte(0x2d5551)];
  const cap = lit(0x9bd7c6);
  const boardDepth = depth / 4;
  for (const side of [-1, 1]) {
    const x = side * (room.width / 2 - .76);
    for (let panel = 0; panel < 4; panel++) {
      const z = front + (panel + .5) * boardDepth;
      box(group, boards[panel % 2], x, .48, z, .15, .92, boardDepth - .055);
      box(group, cap, x, .946, z, .16, .024, boardDepth - .055);
    }
  }
}

const boardAngle = hoop.yaw;
const boardScale = 1.5;
const rimOffset = new THREE.Vector3(0, -.22, hoop.depth / boardScale);

function boardPosition(room) {
  return new THREE.Vector3(room.width / 2 - hoop.wallInset, hoop.height - rimOffset.y * boardScale, room.screenZ + hoop.boardZ);
}

export function basketRim(room) {
  const offset = rimOffset.clone().multiplyScalar(boardScale);
  return boardPosition(room).add(offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), boardAngle));
}

function buildBackboard(group, room) {
  const assembly = new THREE.Group();
  assembly.scale.setScalar(boardScale);
  assembly.position.copy(boardPosition(room));
  assembly.rotation.y = boardAngle;
  group.add(assembly);

  const trim = matte(0x433c40);
  const face = matte(0xe9dfce);
  const rimMaterial = matte(0xd94e2b);
  box(assembly, trim, 0, 0, -.035, 1.24, .77, .085);
  box(assembly, face, 0, 0, .018, 1.17, .70, .05);
  for (const side of [-1, 1]) {
    box(assembly, rimMaterial, 0, -.07 + side * .12, .047, .41, .025, .012);
    box(assembly, rimMaterial, side * .192, -.07, .047, .025, .24, .012);
  }
  const bolts=matte(0x788291);
  for(const side of [-1,1]){
    box(assembly, rimMaterial, side*.53, -.376, -.01, .18, .043, .105);
    for(const h of [-.305,.305]){
      box(assembly,bolts,side*.533,h,.047,.028,.028,.012);
    }
  }
  // Anchor the rotated board from behind, clear of the side wall and light strips.
  const mountLength = (hoop.wallInset - .65) / (-Math.sin(boardAngle) * boardScale);
  for(const height of [-.18,.18]){
    box(assembly, trim, 0, height, -(mountLength+.07)/2, .092, .075, mountLength-.07);
  }
  box(assembly,trim,0,0,-mountLength,.18,.51,.055);
  const strut=box(assembly,bolts,0,0,-(mountLength+.07)/2,.05,.052,Math.hypot(.36,mountLength-.07));
  strut.rotation.x=Math.atan2(.36,mountLength-.07);
  const {y, z} = rimOffset;
  const bracketEnd = z - hoop.radius / boardScale;
  box(assembly, rimMaterial, 0, y, (bracketEnd+.043)/2, .15, .04, bracketEnd-.043);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(hoop.radius / boardScale, hoop.tube / boardScale, 12, 64), rimMaterial);
  rim.rotation.x = -Math.PI / 2;
  rim.position.set(0, y, z);
  assembly.add(rim);

  const strands = [];
  const divisions = 16;
  const rows = 4;
  function knot(i, row) {
    const angle = (i + (row % 2) / 2) * 2 * Math.PI / divisions;
    const fraction = row / rows;
    const radius = THREE.MathUtils.lerp(hoop.netTop, hoop.netBottom, fraction) / boardScale;
    return [radius * Math.cos(angle), -hoop.netDepth * fraction / boardScale, radius * Math.sin(angle)];
  }
  for (let row = 0; row < rows; row++) {
    for (let i = 0; i < divisions; i++) {
      strands.push(...knot(i,row), ...knot(i,row+1), ...knot(i,row), ...knot(i+(row%2?1:-1),row+1));
    }
  }
  const net = new THREE.BufferGeometry();
  net.setAttribute('position', new THREE.Float32BufferAttribute(strands, 3));
  const netMesh = new THREE.LineSegments(net, new THREE.LineBasicMaterial({color: 0xeee3d1}));
  netMesh.position.set(0, y - .01, z);
  assembly.add(netMesh);
}

function buildBasketball(group, room, {front, depth, mid, equipment}) {
  const wood = [0xc8955b, 0xc0915e, 0xd0a26a, 0xc69764, 0xc38f56].map(matte);
  const paint = matte(0x623d35);
  const width = room.width - 2.2;
  const planks = 18;
  const plankDepth = depth / planks;
  box(group, matte(0x865e43), 0, -.013, mid, width, .026, depth);
  for (let row = 0; row < planks; row++) {
    const z = front + (row + .5) * plankDepth;
    const joint = (row % 5 - 2) * width * .13;
    const leftWidth = width / 2 + joint, rightWidth = width / 2 - joint;
    box(group, wood[row % wood.length], (joint - width / 2) / 2, .001, z, leftWidth - .013, .008, plankDepth - .012);
    box(group, wood[(row + 2) % wood.length], (joint + width / 2) / 2, .001, z, rightWidth - .013, .008, plankDepth - .012);
  }
  floorBorder(group, paint, 0, mid, width - .44, depth - .44, .075);
  const baseline = front + .22;
  const arcStart = baseline + depth * .13;
  const radius = Math.min(width * .405, depth * .64);
  floorArc(group, paint, 0, arcStart, radius, .085, Math.PI, Math.PI);
  const keyWidth = width * .24, keyDepth = depth * .40;
  for (const side of [-1, 1]) {
    floorLine(group, paint, side * (radius - .0425), (baseline + arcStart) / 2, .085, arcStart - baseline);
    floorLine(group, paint, side * keyWidth / 2, baseline + keyDepth / 2, .07, keyDepth);
  }
  floorLine(group, paint, 0, baseline + keyDepth, keyWidth, .07);
  floorArc(group, paint, 0, baseline + keyDepth, keyWidth / 2, .07, Math.PI, Math.PI);
  if(equipment)buildBackboard(group, room);
}

export function buildThemeDecor(theme, room, group, equipment=false) {
  const front = room.screenZ + .26;
  const back = rowFloorStart(room.seats[0].row, room.seats) - .33;
  const court = {front, depth: back - front, mid: (front + back) / 2, equipment};
  if (!equipment && (theme==='football'||theme==='basketball'))return displayFloor(theme,room,group,court);
  if (theme === 'football') buildFootball(group, room, court);
  if (theme === 'basketball') buildBasketball(group, room, court);
}
