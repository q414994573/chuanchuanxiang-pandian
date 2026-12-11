"""Build the page watermark from the uncropped opening artwork. Requires Pillow."""
from pathlib import Path
from PIL import Image, ImageChops, ImageFilter

assets = Path(__file__).resolve().parents[1] / 'ordering/assets'
coverage = Image.open(assets / 'emblem-v65.png').convert('L')
# Suppress near-black compression noise in the source matte.
alpha = coverage.point(lambda v: round(max(0, v - 5) * 253 / 250))
soft = alpha.filter(ImageFilter.GaussianBlur(2.5))
# Warm relief, with a highlight and shadow confined to the original strokes.
shade = ImageChops.subtract(ImageChops.offset(soft, -4, -4),
                            ImageChops.offset(soft, 4, 4), scale=4, offset=128)
channels = [shade.point(lambda v, c=c: c + v - 128) for c in (230, 223, 218)]
image = Image.merge('RGBA', (*channels, alpha))
image.quantize(colors=256, method=Image.Quantize.FASTOCTREE).save(assets / 'overlay-relief-aligned.png', optimize=True)
