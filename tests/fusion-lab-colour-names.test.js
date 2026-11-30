// Fusion Lab: plain names for colour cards and families (piece + Digimon; place + role + colour word), all measured.
import { test } from "node:test";
import assert from "node:assert/strict";
import { boneRange, cardName, colourWord, familyName, whereOnPiece } from "../web/fusion-lab-colour-names.js";

test("colour words come from OKLab lightness and hue", () => {
  assert.equal(colourWord([10, 50, 25]), "dark green");
  assert.equal(colourWord([255, 255, 255]), "white");
  assert.equal(colourWord([10, 10, 10]), "black");
  assert.equal(colourWord([150, 20, 20]), "red");
  assert.ok(!/dark dark/.test(colourWord([90, 20, 20])));
});
test("card and family names", () => {
  assert.equal(cardName("Head", "Tuskmon"), "Head - Tuskmon");
  assert.equal(cardName("Head", null), "Head");
  assert.equal(familyName("tip", "accent", "gold"), "Tip - accent, gold");
  assert.equal(familyName(null, "main", "dark green"), "Main skin, dark green");
  assert.equal(familyName(null, null, "white"), "White");
  assert.equal(boneRange([7, 8, 9]), "bones 7-9");
  assert.equal(boneRange([3, 5, 8, 9, 10]), "bones 3, 5, 8-10");
});
test("a family at the far end of a piece is its tip; one spread over the piece has no place", () => {
  const all = Array.from({ length: 20 }, (_, i) => [0, 0, i]);
  assert.equal(whereOnPiece(all, [[0, 0, 18], [0, 0, 19], [0, 0, 17]], [0, 0, 0]), "tip");
  assert.equal(whereOnPiece(all, all, [0, 0, 0]), null);
  assert.equal(whereOnPiece(all, [[0, 0, 1]], [0, 0, 0]), null);
});

import { FamilyNamer, faceTexels } from "../web/fusion-lab-colour-names.js";

// a tiny model: bone 0 (no word) = the body, bone 1 = Head, bones 2 and 3 = Wing; faces on a grid
function tiny() {
  const faces = [];
  for (let i = 0; i < 10; i++) faces.push({ bone: 0, at: [0, i, i % 2 ? 1 : 0], w: 1 });          // body: y 0..9 (top..bottom), z 0 or 1
  for (let i = 0; i < 10; i++) faces.push({ bone: 1, at: [(i - 4.5) * 0.2, -3, i / 9], w: 1 });       // head: width 1.8, centred, z 0..1
  return { names: { 1: "Head" }, par: [-1, 0], origin: [[0, 0, 0], [0, -2, 0]], faces };
}
const fam = (faces, extra = {}) => ({ piece: "torso", faces, texels: 100, pieceTexels: 1000, mean: [100, 100, 100], neighbours: [], ...extra });

test("a family on the body is named by its place on the body; one spread over parts lists them", () => {
  const m = tiny();
  const namer = new FamilyNamer(m, []);
  const low = fam(m.faces.filter((f) => f.bone === 0 && f.at[1] >= 8).map((f) => ({ ...f })));
  assert.equal(namer.where(low), "Hips");
  const mix = fam([...m.faces.filter((f) => f.bone === 0).slice(0, 5), ...m.faces.filter((f) => f.bone === 1).slice(0, 4)]);
  assert.equal(namer.where(mix), "Body and head");
  assert.equal(namer.where(fam([])), null, "no face shows it: no name here");
});
test("Eyes need a small, front, paired family that contrasts with its neighbour; otherwise the plain part word", () => {
  const m = tiny();
  const head = m.faces.filter((f) => f.bone === 1);
  const eyes = [{ bone: 1, at: [-0.7, -3, 0.9], w: 2 }, { bone: 1, at: [0.7, -3, 0.9], w: 2 }];
  const namer = new FamilyNamer(m, [fam(head.map((f) => ({ ...f, w: 40 })), { texels: 400 }), fam(eyes, { texels: 4 })]);
  const dark = { mean: [10, 10, 10], neighbours: [{ mean: [200, 200, 200], n: 5 }], texels: 4 };
  assert.equal(namer.where(fam(eyes, dark)), "Eyes");
  assert.equal(namer.where(fam(eyes, { ...dark, neighbours: [{ mean: [12, 12, 12], n: 5 }] })), "Head", "no contrast: plain part word");
  assert.equal(namer.where(fam([eyes[0] ?? { bone: 1, at: [0, 0, 0], w: 1 }], dark)), "Head", "one eye only is not paired");
  assert.equal(namer.where(fam(eyes.map((e) => ({ ...e, at: [e.at[0], -3, 0.1] })), dark)), "Head", "back of the head is not eyes");
});
test("faceTexels covers the texels inside a triangle and never none", () => {
  const t = faceTexels([0, 0, 256, 0, 0, 256], 4, 4);
  assert.equal(t.length, 10);
  assert.ok(t.includes(0) && !t.includes(15));
  assert.equal(faceTexels([10, 10, 10, 10, 10, 10], 4, 4).length, 1);
});

test("an eye is a small spot: a family spread up and down the head (EYE_BLOB) is not Eyes", () => {
  // a head 1.8 wide, 1 high (y -3..-2), 1 long; the eyes sit at the front on both sides
  const faces = [{ bone: 0, at: [0, 0, 0], w: 1 }];
  for (let i = 0; i < 10; i++) faces.push({ bone: 1, at: [(i - 4.5) * 0.2, -3 + (i % 2), i / 9], w: 1 });
  const m = { names: { 1: "Head" }, par: [-1, 0], origin: [[0, 0, 0], [0, -2, 0]], faces };
  const namer = new FamilyNamer(m, [fam(faces.filter((f) => f.bone === 1).map((f) => ({ ...f, w: 40 })), { texels: 400 })]);
  const dark = { mean: [10, 10, 10], neighbours: [{ mean: [200, 200, 200], n: 5 }], texels: 4 };
  const spot = [-0.7, 0.7].map((x) => ({ bone: 1, at: [x, -2.5, 0.9], w: 2 }));
  assert.equal(namer.where(fam(spot, dark)), "Eyes");
  const stretched = [-0.7, 0.7].flatMap((x) => [-3, -2].map((y) => ({ bone: 1, at: [x, y, 0.9], w: 1 })));
  assert.equal(namer.where(fam(stretched, dark)), "Head", "a family running up and down the head is not a spot");
});

test("a family of the head piece on bones with no part word is the head's, not the chest's", () => {
  const m = tiny();
  const namer = new FamilyNamer(m, []);
  const onBody = fam(m.faces.filter((f) => f.bone === 0).slice(0, 4));
  assert.equal(namer.where(onBody), "Chest");
  assert.equal(namer.where({ ...onBody, piece: "head" }), "Head");
});

test("the head piece, not the part word Head, tells the Eyes rule where the head is (Agumon: the skull bone has no word)", () => {
  // bone 0 = body, bone 1 = skull of the head piece with NO part word; the eyes sit at 0.4 of its length (a long snout)
  const faces = [];
  for (let i = 0; i < 10; i++) faces.push({ bone: 0, at: [0, i, 0], w: 1 });
  for (let i = 0; i < 10; i++) faces.push({ bone: 1, at: [(i - 4.5) * 0.2, -3, i / 9], w: 1 });
  const m = { names: {}, par: [-1, 0], origin: [[0, 0, 0], [0, -2, 0]], faces, pieceOf: ["torso", "head"] };
  const eyes = [{ bone: 1, at: [-0.7, -3, 0.4], w: 2 }, { bone: 1, at: [0.7, -3, 0.4], w: 2 }];
  const head = fam(faces.filter((f) => f.bone === 1).map((f) => ({ ...f, w: 40 })), { texels: 400, piece: "head" });
  const dark = { piece: "head", mean: [10, 10, 10], neighbours: [{ mean: [200, 200, 200], n: 5 }], texels: 4 };
  assert.equal(new FamilyNamer(m, [head]).where(fam(eyes, dark)), "Eyes");
  assert.equal(new FamilyNamer({ ...m, pieceOf: undefined }, [head]).where(fam(eyes, dark)), "Head", "without the pieces the part word is needed, and the skull has none (still the head's by its piece)");
});

test("Claws: a small light family at the tip of a foot chain; a big one is the foot", () => {
  const faces = [{ bone: 0, at: [0, 0, 0], w: 1 }];
  for (let i = 0; i <= 10; i++) faces.push({ bone: i < 5 ? 1 : 2, at: [0, 0, i], w: 1 });
  const m = { names: { 1: "Foot", 2: "Foot" }, par: [-1, 0, 1], origin: [[0, 0, 0], [0, 0, 0], [0, 0, 5]], faces };
  const tip = faces.filter((f) => f.at[2] >= 9);
  const light = { mean: [240, 240, 240], neighbours: [{ mean: [30, 30, 30], n: 9 }], pieceTexels: 1000 };
  const namer = new FamilyNamer(m, []);
  assert.equal(namer.where(fam(tip, { ...light, texels: 100 })), "Claws");
  assert.equal(namer.where(fam(tip, { ...light, texels: 200 })), "Foot", "200 of 1000 texels (over CLAW_SIZE) is the foot itself");
});

// an eye of several colour families (Tuskmon: purple, grey, green) that touch each other: each is too close to its sibling to pass alone, together they are one spot
function eyeParts(at) {
  const spot = (x, y, z) => [-x, x].map((sx) => ({ bone: 1, at: [sx, y, z], w: 2 }));
  return [
    fam(spot(0.7, at.y, at.z), { key: "head|1", piece: "head", texels: 4, mean: [70, 60, 80], neighbours: [{ mean: [100, 100, 100], n: 6, key: "head|2" }, { mean: [20, 40, 20], n: 3, key: "head|0" }] }),
    fam(spot(0.7, at.y, at.z), { key: "head|2", piece: "head", texels: 4, mean: [100, 100, 100], neighbours: [{ mean: [70, 60, 80], n: 6, key: "head|1" }, { mean: [20, 40, 20], n: 3, key: "head|0" }] }),
  ];
}
const clusterModel = () => {
  const m = { ...tiny(), pieceOf: ["torso", "head"] };
  const skin = fam(m.faces.filter((f) => f.bone === 1).map((f) => ({ ...f, w: 40 })), { key: "head|0", piece: "head", texels: 400, mean: [20, 40, 20] });
  return { m, skin };
};
test("an eye of several colour families that touch each other is Eyes as a cluster; one of them alone is not", () => {
  const { m, skin } = clusterModel();
  const [a, b] = eyeParts({ y: -2.5, z: 0.9 });
  const alone = new FamilyNamer(m, [skin, a ?? skin]);
  assert.equal(alone.where(a ?? skin), "Head", "the purple part alone touches the grey part most: no contrast");
  const namer = new FamilyNamer(m, [skin, a ?? skin, b ?? skin]);
  assert.equal(namer.where(a ?? skin), "Eyes");
  assert.equal(namer.where(b ?? skin), "Eyes");
  assert.equal(namer.where(skin), "Head");
});
test("a cluster that runs along the mouth, or does not stand out from the skin, is not Eyes", () => {
  const { m, skin } = clusterModel();
  const [a, b] = eyeParts({ y: -2.5, z: 0.9 });
  if (!a || !b) throw new Error("test setup");
  const wide = (f, y) => ({ ...f, faces: f.faces.flatMap((x) => [{ ...x, at: [x.at[0], -3, x.at[2]] }, { ...x, at: [x.at[0], -2, x.at[2]] }]).map((x, i) => (i % 2 ? { ...x, at: [x.at[0], y, x.at[2]] } : x)) });
  const along = new FamilyNamer(m, [skin, wide(a, -2), wide(b, -3)]);
  assert.equal(along.where(wide(a, -2)), "Head", "spread up and down: a mouth line, not a spot");
  const flat = (f) => ({ ...f, neighbours: f.neighbours.map((n) => (n.key === "head|0" ? { ...n, mean: [85, 80, 90] } : n)) });
  const same = new FamilyNamer(m, [skin, flat(a), flat(b)]);
  assert.equal(same.where(flat(a)), "Head", "the same colour as the skin around it: no eye");
});
