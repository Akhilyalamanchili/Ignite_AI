import type { Batch } from "./model";

const foliage = [
  ["#1d4229", "#2a5735", "#386b42", "#4b7d4c"],
  ["#244522", "#34592d", "#456e36", "#588240"],
  ["#194238", "#245746", "#336b54", "#468064"],
];

export function shadeTree(b: Batch, x: number, z: number, seed: number, size: number) {
  const colors = foliage[seed % foliage.length];
  const narrow = seed % 5 === 1;
  const breadth = size * (narrow ? .54 : 1);
  const height = size * (narrow ? 1.45 : 1.05);
  b.part("cylinder", x, height * .35, z, size * .085, height * .7, size * .085, "#70563e");
  for (let k = 0; k < 8; k++) {
    const angle = seed + k * 2.4;
    const radius = breadth * (.28 - .027*k);
    const width = breadth * (.71 - .037*k);
    b.part("leaves", x + Math.cos(angle)*radius, height*(.56+.065*k),
      z + Math.sin(angle)*radius, width, height*.47, width*.94, colors[Math.floor(k/2)], angle);
  }
}

// A small public garden fits within one residential parcel.
export function garden(b: Batch, x: number, z: number, seed: number) {
  b.box(x,.014,z,15.6,.12,12.8,"#897c65");
  b.box(x,.09,z,15.2,.09,12.4,seed%2 ? "#294d2b" : "#305730");
  b.box(x,.16,z,1.45,.08,12.4,"#c6ac87");
  b.box(x,.16,z+1.8,14.8,.08,1.1,"#c6ac87");
  for (const side of [-1,1]) {
    shadeTree(b,x+side*4.4,z-2.8,seed+(side+1),4.5+seed%3);
    b.box(x+side*4,.21,z+4.7,5.1,.17,1.6,"#765e47");
    for (let k=0;k<8;k++) {
      const px=x+side*4-2.2+k*.62, pz=z+4.7+.27*Math.sin(k*2.4);
      b.part("leaves",px,.54,pz,.92,.68,.99,"#244a2a",k);
      b.part("ball",px+.04,.86,pz,.37,.20,.39,["#c87972","#d1aa52","#ac728e"][seed%3],k);
    }
    b.box(x+side*1.65,.54,z-.2,.53,.12,1.9,"#976c49");
    b.box(x+side*1.88,.82,z-.2,.09,.48,1.9,"#885e42");
    for(const offset of [-.65,.65])
      b.box(x+side*1.65,.32,z-.2+offset,.38,.45,.12,"#444d47");
  }
}
