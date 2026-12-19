import assert from "node:assert/strict";
import test from "node:test";
import JsBarcode from "jsbarcode";
import { PNG } from "pngjs";
import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  HybridBinarizer,
  MultiFormatReader,
  RGBLuminanceSource,
} from "@zxing/library";

function renderCode128(value) {
  const Encoder = JsBarcode.getModule("CODE128");
  const encoder = new Encoder(value, {});
  if (!encoder.valid()) throw new Error(`CODE128 rejected ${value}`);
  const bits = String(encoder.encode().data);
  const quiet = 24;
  const modulePx = 3;
  const width = (bits.length + quiet * 2) * modulePx;
  const height = 90;
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const moduleIndex = Math.floor(x / modulePx) - quiet;
      const black = moduleIndex >= 0 && moduleIndex < bits.length && bits[moduleIndex] === "1";
      const offset = (y * width + x) * 4;
      const channel = black ? 0 : 255;
      png.data[offset] = channel;
      png.data[offset + 1] = channel;
      png.data[offset + 2] = channel;
      png.data[offset + 3] = 255;
    }
  }
  return png;
}

function decode(png) {
  const luminances = new Uint8ClampedArray(png.width * png.height);
  for (let i = 0, p = 0; i < png.data.length; i += 4, p += 1) {
    luminances[p] = png.data[i];
  }
  const source = new RGBLuminanceSource(luminances, png.width, png.height);
  const reader = new MultiFormatReader();
  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128]);
  hints.set(DecodeHintType.TRY_HARDER, true);
  reader.setHints(hints);
  return reader.decode(new BinaryBitmap(new HybridBinarizer(source))).getText();
}

test("a printed Code128 label decodes to the variant SKU", () => {
  const sku = "LDZ-S-0012-BK";
  assert.equal(decode(renderCode128(sku)), sku);
});
