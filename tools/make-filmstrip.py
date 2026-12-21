"""Make nib-filmstrip.png: a film strip of ten moments from the demo film.

    python tools/make-filmstrip.py

Every frame is a square cut out of one picture of demo.mp4 (tools/make-demo-video.mjs makes that), scaled down.
Nothing is drawn over the pictures. The strip around them (the dark band, the holes, the numbers) is drawn here.
Needs Pillow, and ffmpeg: the one in the FFMPEG environment variable, or the one that comes with imageio_ffmpeg.
"""
import io, os, pathlib, subprocess
from PIL import Image, ImageDraw, ImageFont

root = pathlib.Path(__file__).resolve().parent.parent
FILM = root / "demo.mp4"
OUT = root / "nib-filmstrip.png"
try:
    FFMPEG = os.environ.get("FFMPEG") or __import__("imageio_ffmpeg").get_ffmpeg_exe()
except ImportError:
    FFMPEG = "ffmpeg"

# The moments: seconds into the film, the left edge of the cut and its side, both in the film's own dots (1920 x 1080).
# Every cut puts the ground line at the same height in its frame, so Nib stands on one line along the whole strip.
SHOTS = [
    (0.80,    0, 540),   # he walks onto the page (the film's camera has not moved in yet, so this cut is smaller)
    (3.60,  448, 800),   # an apple is drawn (a wider cut, to hold him and the pencil)
    (7.30,  640, 720),   # "apple!"
    (10.50, 552, 720),   # "Ooh, a very fancy hat!"
    (13.00, 606, 720),   # he eats it
    (14.70, 590, 720),   # a cloud is drawn over his head
    (19.30, 558, 720),   # it falls on him
    (21.60, 667, 800),   # "Free hat! Fluffy one!" (a wider cut, to hold his words and the cloud)
    (25.80, 564, 720),   # it rains on him and lifts off
    (28.30, 558, 720),   # "Hey, my hat!"
]
GROUND, BELOW = 866, 0.032          # the ground line in the film's pictures, and how much of a frame lies under it:
                                    # little, since the film's closing words sit just under the line in the last pictures

FRAME, GAP, SIDE = 480, 20, 30      # a frame's side, the space between two, the space at each end
BAND = 90                           # the dark band above and below the frames
HOLE_W, HOLE_H, PITCH = 30, 36, 60  # the holes along both edges
INK, PAPER, AMBER = (25, 26, 60), (244, 242, 232), (242, 182, 50)   # Nib's ink, his paper, his pencil

def picture(at):
    """One picture of the film, at its full size."""
    png = subprocess.run([FFMPEG, "-hide_banner", "-loglevel", "error", "-ss", "%.3f" % at, "-i", str(FILM),
                          "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"], check=True, capture_output=True).stdout
    return Image.open(io.BytesIO(png)).convert("RGB")

def rounded(size, radius, scale=4):
    """A soft-edged mask for a box with rounded corners."""
    big = Image.new("L", (size[0] * scale, size[1] * scale), 0)
    ImageDraw.Draw(big).rounded_rectangle([0, 0, big.width - 1, big.height - 1], radius * scale, fill=255)
    return big.resize(size, Image.LANCZOS)

def font(px):
    for name in ("consolab.ttf", "arialbd.ttf", "DejaVuSansMono-Bold.ttf"):
        try: return ImageFont.truetype(name, px)
        except OSError: pass
    return ImageFont.load_default()

W = SIDE * 2 + len(SHOTS) * FRAME + (len(SHOTS) - 1) * GAP
H = BAND * 2 + FRAME
strip = Image.new("RGB", (W, H), INK)

# The holes, along the top and the bottom.
hole = rounded((HOLE_W, HOLE_H), 7)
paper = Image.new("RGB", (HOLE_W, HOLE_H), PAPER)
first = (W % PITCH + PITCH - HOLE_W) // 2
for x in range(first, W - HOLE_W + 1, PITCH):
    strip.paste(paper, (x, 22), hole)
    strip.paste(paper, (x, H - 22 - HOLE_H), hole)

# The frames, and a number under each as on the edge of a real film.
draw, small, mask = ImageDraw.Draw(strip), font(17), rounded((FRAME, FRAME), 9)
for i, (at, left, side) in enumerate(SHOTS):
    shot = picture(at)
    top = round(GROUND + BELOW * side) - side
    assert 0 <= left and left + side <= shot.width and 0 <= top and top + side <= shot.height, (at, left, top, side)
    cut = shot.crop((left, top, left + side, top + side)).resize((FRAME, FRAME), Image.LANCZOS)
    x = SIDE + i * (FRAME + GAP)
    strip.paste(cut, (x, BAND), mask)
    draw.text((x + 4, BAND + FRAME + 5), "\u25b8 %d" % (i + 1), font=small, fill=AMBER)
address = "toontalk.github.io/nib"
draw.text((W - SIDE - 4 - draw.textlength(address, font=small), BAND + FRAME + 5), address, font=small, fill=AMBER)

strip.save(OUT, optimize=True)
print("wrote", OUT, "%d x %d," % strip.size, OUT.stat().st_size // 1024, "KB")
