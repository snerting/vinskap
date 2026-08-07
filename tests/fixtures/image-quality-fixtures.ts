type Pixel = [number, number, number];

function image(width: number, height: number, pixel: (x: number, y: number) => Pixel): { data: Uint8ClampedArray; width: number; height: number } {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [red, green, blue] = pixel(x, y);
      const offset = (y * width + x) * 4;
      data[offset] = red;
      data[offset + 1] = green;
      data[offset + 2] = blue;
      data[offset + 3] = 255;
    }
  }
  return { data, width, height };
}

const width = 180;
const height = 120;

export const imageQualityFixtures = {
  readableLabel: image(width, height, (x, y) => {
    const central = x > 25 && x < 155 && y > 18 && y < 102;
    if (!central) return [108, 88, 92];
    const ink = (Math.floor(x / 3) + Math.floor(y / 5)) % 2 === 0;
    return ink ? [38, 30, 32] : [224, 213, 190];
  }),
  darkLabel: image(width, height, () => [16, 14, 15]),
  blurryLabel: image(width, height, (x) => {
    const value = 95 + Math.round((x / width) * 30);
    return [value, value, value];
  }),
  glareLabel: image(width, height, (x, y) => {
    if (x > 48 && x < 130 && y > 25 && y < 88) return [252, 252, 250];
    const value = (Math.floor(x / 3) + Math.floor(y / 3)) % 2 ? 55 : 190;
    return [value, value, value];
  }),
  distantLabel: image(width, height, (x, y) => {
    const small = x > 78 && x < 102 && y > 48 && y < 72;
    if (!small) return [118, 118, 118];
    return (x + y) % 2 ? [30, 30, 30] : [225, 225, 225];
  }),
};
