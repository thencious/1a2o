import { PNG } from "pngjs";

export function validPng() {
  const png = new PNG({ width: 1, height: 1 });
  png.data.set([23, 45, 67, 255]);
  return PNG.sync.write(png);
}
