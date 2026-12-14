/**
 * The files of a portrait (scripts/portraits/ makes them all, in one canonical frame: face centred, its centre at
 * 0.36 of the height, ≈0.19 of the height tall; every image is a cut-out with alpha):
 *  · `hd`    <id>.webp        1040×1248, the slab on a computer (the roster's `imagePath`);
 *  · `sd`    sd/<id>.webp     640×768, the slab on a telephone, and large pictures in the page;
 *  · `thumb` thumb/<id>.webp  256×307, every small picture in the page;
 *  · `depth` depth/<id>.webp  520×624, the relief: normal xy in R and G (x right, y up), height in B (0 the backdrop,
 *    ≈0.22 on the outline, 1 the nearest point). Data, not colour.
 */
export type PortraitFile = 'hd' | 'sd' | 'thumb' | 'depth';

/** The url of one file of a portrait, from its `imagePath` ("/assets/portraits/<id>.webp"). */
export function portraitUrl(imagePath: string, file: PortraitFile): string {
  if (file === 'hd' || !imagePath) return imagePath;
  const cut = imagePath.lastIndexOf('/');
  return `${imagePath.slice(0, cut + 1)}${file}/${imagePath.slice(cut + 1)}`;
}

/** A picture in the page: the thumbnail, or the `sd` file for a large one (a detail sheet, a hero card). */
export function portraitSrc(c: { imagePath: string }, large = false): string {
  return portraitUrl(c.imagePath, large ? 'sd' : 'thumb');
}
