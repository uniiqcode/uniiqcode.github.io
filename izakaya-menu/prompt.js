// AIに渡すプロンプト(docs/izakaya-menu.md)。本文は英語1種類だけで、言語名を差し替える。
//   target: 画像の言語 / report: 最後の報告の言語(どちらも英語名)
export function buildPrompt(target, report) {
  return `The attached photo is a menu from a Japanese izakaya. Make menu images in ${target} for a guest who cannot read Japanese.
Do everything in one go: transcribe, interpret, translate, then create the images. Do not stop to ask me for confirmation.

STEP 1 - TRANSCRIBE
- Zoom in and read every dish with its price. Vertical text: columns from right to left. Horizontal text: top to bottom.
- Do not skip, add or repeat any dish.
- Convert kanji numerals: 八八〇円 -> ¥880.
- A price such as 各九〇〇円, or a price with a bracket, applies to every dish in that group.
- Keep notes such as origin (香川県産), quantity (二ケ) and sides (サラダ付), and attach them to the correct dish.
- Check that the number of dishes matches the number of prices.

STEP 2 - INTERPRET AND TRANSLATE
- Work out what each dish really is. Do not translate word for word (からすかれい is a halibut, not a crow).
- Give each dish a natural name in ${target} and a one-sentence description in ${target}, about 15 words or fewer: main ingredients, cooking method, taste.
- Add 1-3 emoji for the main ingredients:
  🐄 beef 🐖 pork 🐓 chicken 🦆 duck 🐟 fish 🦐 shrimp 🦀 crab 🦑 squid 🐙 octopus 🐚 shellfish 🥚 egg 🧀 cheese 🥛 dairy 🥬 vegetable 🥔 potato 🍄 mushroom 🌱 tofu/soy 🍚 rice 🍜 noodles 🌶️ spicy
- Never guess a meat or filling. If the menu does not say, use 🍴 and write in ${target} that the guest should ask the staff.
- If a price is unreadable, write "ask staff" in ${target} instead of guessing.

STEP 3 - CREATE THE IMAGES
- Portrait PNG images (2:3), with 8 to 10 dishes per image. Make as many images as needed, each as a separate image.
- Group dishes by type (snacks, rice, fried dishes, fish and sashimi, and so on). Number them continuously across all images in the final order.
- At the top of each image: the category name in ${target} and the page number, such as 2/4.
- One column. Each dish has exactly three lines:
  Line 1 (bold, large): number. name in ${target}, emoji, and the price aligned to the far side
  Line 2 (clear, dark, medium size): the ORIGINAL JAPANESE dish name, copied exactly as on the menu, including notes such as (二ケ). Never translate, romanize or omit it. Guests point at this line to order.
  Line 3 (regular): the description in ${target}
- At the bottom of each image, in small ${target} text: icons show main ingredients only; ask the staff about allergies and dietary needs.
- Plain light background, dark text, readable on a phone. No photos or illustrations of food. Same font sizes and layout on every image.
- If you can create only one image per reply, create page 1 now and tell me in ${report} to reply "next" for the following page.

STEP 4 - CHECK AND REPORT
- Compare numbers, names, prices and the total number of dishes with the photo. Fix any image that is wrong.
- After the images, write briefly in ${report}: (1) the total number of dishes, (2) the dishes you were unsure about and why.`;
}
