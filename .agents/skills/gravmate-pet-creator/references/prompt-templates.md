# Pet Spritesheet Prompt Templates

Replace `<CHARACTER_DESC>` with a concise, consistent description of the character's outfit, colors, hair/ears, and proportions.

## 1. Character Reference Sheet (`raw/character-ref.png`, 1:1)
> Cute 2D chibi desktop pet character illustration, `<CHARACTER_DESC>`.
> 2-head-tall chibi proportions, clean crisp dark outlines, vibrant anime cel-shading, full body standing facing 3/4 right, feet clearly visible.
> Isolated centered on a flat solid chroma green (`#00FF00`) background. NO shadows on the ground, NO text, NO props behind the character.

## 2. Single-Row Animation Strip (`1×N`, wide 16:5 or 16:4)
> Horizontal 2D game sprite animation strip with **exact `<N>` evenly spaced frames in 1 single row** of the exact same chibi character from the reference image (`<CHARACTER_DESC>`).
> Animation: `<ACTION_DESCRIPTION>` (e.g. "gentle standing breathing cycle", "bouncy walk cycle", "sitting and typing on a tiny laptop").
> Facing: **strictly facing RIGHT** (or **strictly facing FRONT** for Row 8 `pinched`).
> Keep identical character size, identical outfit/colors, and consistent foot baseline across all `<N>` frames.
> Flat solid pure chroma green (`#00FF00`) background, NO grid lines, NO borders, NO ground shadow, NO text, NO frame numbers.

## Row Action Descriptions
- **Row 0 (`idle`, 7 frames, right)**: subtle standing idle breathing cycle, gentle ear/hair bob and blink.
- **Row 1 (`walkRight`, 8 frames, right)**: cheerful looping walk cycle moving toward the right.
- **Row 3 (`happy`, 4 frames, right)**: joyful little celebration hop with sparkles / raised hands.
- **Row 4 (`wave`, 5 frames, right)**: friendly greeting waving one hand toward the viewer while angled right.
- **Row 5 (`working`, 8 frames, right)**: sitting happily typing on a tiny glowing laptop, facing right.
- **Row 6 (`sleep`, 6 frames, right)**: cozy curled-up nap / dozing pose with gentle breathing, facing right.
- **Row 7 (`angry`, 6 frames, right)**: cute puffed-cheek pout / stomping foot, facing right.
- **Row 8 (`pinched`, 6 frames, front)**: dangling helplessly in mid-air as if gently lifted by the scruff, facing strictly front, kicking little feet.
