import assert from "node:assert/strict";
import { test } from "node:test";
import { readClaimDayFromImage } from "./exif-date";

function buildJpegWithExif(tags: {
  dateTimeOriginal?: string;
  offsetTimeOriginal?: string;
  modifyDate?: string;
}): Buffer {
  const chunks: { tag: number; value: string; ifd: "exif" | "0" }[] = [];
  if (tags.dateTimeOriginal) {
    chunks.push({ tag: 0x9003, value: tags.dateTimeOriginal, ifd: "exif" });
  }
  if (tags.offsetTimeOriginal) {
    chunks.push({ tag: 0x9011, value: tags.offsetTimeOriginal, ifd: "exif" });
  }
  if (tags.modifyDate) {
    chunks.push({ tag: 0x0132, value: tags.modifyDate, ifd: "0" });
  }

  const ifd0Tags = chunks.filter((c) => c.ifd === "0");
  const exifTags = chunks.filter((c) => c.ifd === "exif");
  const ifd0Count = ifd0Tags.length + (exifTags.length ? 1 : 0);
  const ifd0Start = 8;
  const ifd0Size = 2 + 12 * ifd0Count + 4;
  const exifStart = ifd0Start + ifd0Size;
  const exifSize = exifTags.length ? 2 + 12 * exifTags.length + 4 : 0;
  let cursor = exifStart + exifSize;

  const values = [...ifd0Tags, ...exifTags].map((tag) => {
    const bytes = Buffer.from(`${tag.value}\0`, "ascii");
    const offset = cursor;
    cursor += bytes.length;
    return { ...tag, bytes, offset };
  });

  const tiff = Buffer.alloc(cursor);
  tiff.writeUInt16LE(0x4949, 0);
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(ifd0Start, 4);
  tiff.writeUInt16LE(ifd0Count, ifd0Start);

  let entry = ifd0Start + 2;
  const writeAscii = (tag: number, bytes: Buffer, offset: number) => {
    tiff.writeUInt16LE(tag, entry);
    tiff.writeUInt16LE(2, entry + 2);
    tiff.writeUInt32LE(bytes.length, entry + 4);
    tiff.writeUInt32LE(offset, entry + 8);
    entry += 12;
  };

  for (const value of values.filter((v) => v.ifd === "0")) {
    writeAscii(value.tag, value.bytes, value.offset);
  }
  if (exifTags.length) {
    tiff.writeUInt16LE(0x8769, entry);
    tiff.writeUInt16LE(4, entry + 2);
    tiff.writeUInt32LE(1, entry + 4);
    tiff.writeUInt32LE(exifStart, entry + 8);
    entry += 12;
  }
  tiff.writeUInt32LE(0, entry);

  if (exifTags.length) {
    entry = exifStart;
    tiff.writeUInt16LE(exifTags.length, exifStart);
    entry = exifStart + 2;
    for (const value of values.filter((v) => v.ifd === "exif")) {
      writeAscii(value.tag, value.bytes, value.offset);
    }
    tiff.writeUInt32LE(0, entry);
  }

  for (const value of values) value.bytes.copy(tiff, value.offset);

  const header = Buffer.from("Exif\0\0", "ascii");
  const payload = Buffer.concat([header, tiff]);
  const app1 = Buffer.alloc(4 + payload.length);
  app1.writeUInt16BE(0xffe1, 0);
  app1.writeUInt16BE(payload.length + 2, 2);
  payload.copy(app1, 4);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app1, Buffer.from([0xff, 0xd9])]);
}

test("reads the Hong Kong Claim day from JPEG EXIF and ignores a modify date", async () => {
  const withOffset = buildJpegWithExif({
    dateTimeOriginal: "2026:03:02 00:30:00",
    offsetTimeOriginal: "+09:00",
    modifyDate: "2026:12:06 10:41:00",
  });
  assert.equal(await readClaimDayFromImage(withOffset), "2026-03-01");

  const naive = buildJpegWithExif({ dateTimeOriginal: "2026:03:01 20:00:00" });
  assert.equal(await readClaimDayFromImage(naive), "2026-03-01");

  const onlySaved = buildJpegWithExif({ modifyDate: "2026:12:06 10:41:00" });
  assert.equal(await readClaimDayFromImage(onlySaved), null);
  assert.equal(await readClaimDayFromImage(Buffer.from("not-an-image")), null);
});
