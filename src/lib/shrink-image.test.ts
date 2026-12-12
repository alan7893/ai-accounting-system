import { test } from "node:test";
import assert from "node:assert/strict";
import { fitWithin, jpegName, shouldShrink } from "./shrink-image";

test("only large photos are shrunk", () => {
  assert.equal(shouldShrink("image/jpeg", 2_900_000), true);
  assert.equal(shouldShrink("image/jpeg", 500_000), false);
  assert.equal(shouldShrink("application/pdf", 5_000_000), false);
});

test("fitWithin keeps the shape and caps the long side", () => {
  assert.deepEqual(fitWithin(3024, 4032), { width: 1500, height: 2000 });
  assert.deepEqual(fitWithin(1200, 800), { width: 1200, height: 800 });
});

test("jpegName swaps the extension", () => {
  assert.equal(jpegName("IMG_1234.HEIC"), "IMG_1234.jpg");
  assert.equal(jpegName("receipt"), "receipt.jpg");
});
