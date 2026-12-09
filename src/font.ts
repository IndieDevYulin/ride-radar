// font — the letters inside the radar picture: the classic 5 × 7 dot-matrix face of character displays, for the printable
// ASCII range. A glyph is 5 columns; a column is one byte, its lowest bit the top row. Glyphs stand 6 pixels apart.
// (The text beside the radar is not drawn here: that is the glasses' own font, in text containers.)
// test/paint.test.ts draws every glyph and holds a few of them to their shape.

const HEX =
  '0000000000' + '00005f0000' + '0007000700' + '147f147f14' + '242a7f2a12' + '2313086462' + '3649552250' + '0005030000' + //  !"#$%&'
  '001c224100' + '0041221c00' + '082a1c2a08' + '08083e0808' + '0050300000' + '0808080808' + '0060600000' + '2010080402' + // ()*+,-./
  '3e5149453e' + '00427f4000' + '4261514946' + '2141454b31' + '1814127f10' + '2745454539' + '3c4a494930' + '0171090503' + // 01234567
  '3649494936' + '064949291e' + '0036360000' + '0056360000' + '0008142241' + '1414141414' + '4122140800' + '0201510906' + // 89:;<=>?
  '324979413e' + '7e1111117e' + '7f49494936' + '3e41414122' + '7f4141221c' + '7f49494941' + '7f09090101' + '3e41415132' + // @ABCDEFG
  '7f0808087f' + '00417f4100' + '2040413f01' + '7f08142241' + '7f40404040' + '7f0204027f' + '7f0408107f' + '3e4141413e' + // HIJKLMNO
  '7f09090906' + '3e4151215e' + '7f09192946' + '4649494931' + '01017f0101' + '3f4040403f' + '1f2040201f' + '7f2018207f' + // PQRSTUVW
  '6314081463' + '0304780403' + '6151494543' + '00007f4141' + '0204081020' + '41417f0000' + '0402010204' + '4040404040' + // XYZ[\]^_
  '0001020400' + '2054545478' + '7f48444438' + '3844444420' + '384444487f' + '3854545418' + '087e090102' + '081454543c' + // `abcdefg
  '7f08040478' + '00447d4000' + '2040443d00' + '007f102844' + '00417f4000' + '7c04180478' + '7c08040478' + '3844444438' + // hijklmno
  '7c14141408' + '081414187c' + '7c08040408' + '4854545420' + '043f444020' + '3c4040207c' + '1c2040201c' + '3c4030403c' + // pqrstuvw
  '4428102844' + '0c5050503c' + '4464544c44' + '0008364100' + '00007f0000' + '0041360800' + '0201020402'                  // xyz{|}~

export const GLYPH_W = 5, GLYPH_H = 7, ADVANCE = 6
const FIRST = 0x20, LAST = 0x7e

/** The 5 column bytes of a character. An accented letter is drawn as its plain letter. Anything else outside printable
 *  ASCII is drawn as '?', never left out. */
export function glyph(ch: string): number[] {
  let code = ch.normalize('NFD').charCodeAt(0)
  if (!(code >= FIRST && code <= LAST)) code = 0x3f
  const at = (code - FIRST) * 10
  return [0, 1, 2, 3, 4].map(c => parseInt(HEX.slice(at + c * 2, at + c * 2 + 2), 16))
}

/** How wide a line of text is in the picture, in pixels (no gap after the last glyph). */
export const textWidth = (s: string): number => (s.length ? s.length * ADVANCE - 1 : 0)
