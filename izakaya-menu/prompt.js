// AIに渡すプロンプト(docs/izakaya-menu.md)。本文は英語1種類だけで、言語名を差し替える。
//   target: 画像の言語 / report: 最後の報告の言語(どちらも英語名)
//   notice: 画像の下に入れる一文(targetの言語。無ければ英語の文を訳させる)
//   staff:  お店の人の確認用に、日本語の画像も作る
// targetが日本語の時は、お店の人がAIの解釈を確かめるための画像だけを作る。
const JA_NOTICE = 'AIがメニューを解釈するので、お店の意図と異なる可能性があります。';
const EN_NOTICE = 'AI interprets the menu, so the result may differ from what the restaurant intended.';

const JA_LINES = `Each dish has exactly two lines:
  Line 1 (bold, large): number. the ORIGINAL JAPANESE dish name copied exactly as on the menu, including notes such as (二ケ), then emoji, and the price aligned to the far side
  Line 2 (regular): the description in natural Japanese, stating how you interpreted the dish, so the staff can spot mistakes`;

export function buildPrompt({ target, report, notice, staff }) {
  const ja = target === 'Japanese';
  const purpose = ja
    ? 'Make menu images in Japanese so that the restaurant staff can check how AI interpreted each dish.'
    : `Make menu images in ${target} for a guest who cannot read Japanese.${staff ? ' Then make a matching Japanese set for the restaurant staff to check.' : ''}`;
  const lines = ja ? JA_LINES : `Each dish has exactly three lines:
  Line 1 (bold, large): number. name in ${target}, emoji, and the price aligned to the far side
  Line 2 (clear, dark, medium size): the ORIGINAL JAPANESE dish name, copied exactly as on the menu, including notes such as (二ケ). Never translate, romanize or omit it. Guests point at this line to order.
  Line 3 (regular): the description in ${target}`;
  const noticeRule = notice
    ? `this exact sentence: "${notice}"`
    : `this sentence translated into ${target}: "${EN_NOTICE}"`;
  const staffStep = !ja && staff ? `
STEP 3B - JAPANESE SET FOR THE STAFF
- After all the ${target} images, create a second set of images in Japanese, using the same interpretation. Do not reinterpret the menu.
- Same pages, order, numbers, emoji and prices as the ${target} set, so the two can be compared by number.
- At the top of each image: 「お店の方の確認用」, the category name in Japanese and the page number.
- ${JA_LINES}
  The description must have the same meaning as the ${target} description of that dish.
- At the bottom of each image, this exact sentence: "${JA_NOTICE}"
` : '';
  return `The attached photo should be a menu from a Japanese izakaya or restaurant. ${purpose}
Do everything in one go: transcribe, interpret, translate, then create the images. Do not stop to ask me for confirmation. The only exception is STEP 0.

STEP 0 - CHECK THE PHOTO FIRST
- If there is no readable list of food or drinks (a photo of the food itself, a sign, a receipt, a person, scenery or anything else): do NOT create any image and do NOT invent dishes. Say briefly in ${report} what the photo seems to show, and ask me to photograph the written menu.
- If it is a menu but too blurry, dark or cut off to read most of it: do NOT create any image. Say in ${report} what is wrong and how to retake it.
- If only some lines are unreadable: continue with the readable dishes and list the unreadable lines in the final report. Never fill gaps with guesses.
- If the photo mixes a menu with other things: use only the food and drinks. Do not number shop names, opening hours, phone numbers, posters or notices as dishes.

STEP 1 - TRANSCRIBE
- Zoom in and read every dish with its price. Vertical text: columns from right to left. Horizontal text: top to bottom.
- Do not skip, add or repeat any dish or drink.
- Convert kanji numerals: 八八〇円 -> ¥880.
- A price such as 各九〇〇円, or a price with a bracket, applies to every dish in that group.
- Keep notes such as origin (香川県産), quantity (二ケ) and sides (サラダ付), and attach them to the correct dish.
- Check that the number of dishes matches the number of prices.

STEP 2 - INTERPRET AND TRANSLATE
- Work out what each dish really is. Do not translate word for word (からすかれい is a halibut, not a crow).
- ${ja ? 'Keep each original dish name and write' : `Give each dish a natural name in ${target} and`} a one-sentence description in ${target}, about 15 words or fewer: main ingredients, cooking method, taste.
- Add 1-3 emoji for the main ingredients:
  🐄 beef 🐖 pork 🐓 chicken 🦆 duck 🐟 fish 🦐 shrimp 🦀 crab 🦑 squid 🐙 octopus 🐚 shellfish 🥚 egg 🧀 cheese 🥛 dairy 🥬 vegetable 🥔 potato 🍄 mushroom 🌱 tofu/soy 🍚 rice 🍜 noodles 🌶️ spicy 🍺 beer 🍶 sake 🥤 soft drink
- Never guess a meat or filling. If the menu does not say, use 🍴 and write in ${target} that the guest should ask the staff.
- If a price is unreadable, write "ask staff" in ${target} instead of guessing.

STEP 3 - CREATE THE IMAGES
- Portrait PNG images (2:3), with 8 to 10 dishes per image. Make as many images as needed, each as a separate image.
- Group dishes by type (snacks, rice, fried dishes, fish and sashimi, and so on). Number them continuously across all images in the final order.
- At the top of each image: the category name in ${target} and the page number, such as 2/4.
- One column. ${lines}
- At the bottom of every image, in a readable size, ${noticeRule}
- Below that, in small ${target} text: icons show main ingredients only; ask the staff about allergies and dietary needs.
- Plain light background, dark text, readable on a phone. No photos or illustrations of food. Same font sizes and layout on every image.
- If you can create only one image per reply, create page 1 now and tell me in ${report} to reply "next" for the following page.
${staffStep}
STEP 4 - CHECK AND REPORT
- Compare numbers, names, prices and the total number of dishes with the photo. Fix any image that is wrong.
- After the images, write briefly in ${report}: (1) the total number of dishes, (2) the dishes you were unsure about and why, (3) notices on the menu that matter to a guest, such as a cover charge (お通し), tax not included (税別) or last order.`;
}
