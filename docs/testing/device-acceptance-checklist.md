# Device acceptance checklist (v1.1.7)

Manual checks on real phones. **Nothing here counts as passed until it has been done on a physical device.** Automated browser tests (Playwright on desktop Edge, including a 375 × 812 "mobile" viewport) and text-only OCR fixtures do not replace these checks. In particular, a text fixture does not show how well OCR reads a real photograph.

Mark each cell ✅ pass, ❌ fail (with a note) or — not applicable. Record the date, device model, OS and browser version.

| # | Check | iPhone Safari | iPhone PWA (Home Screen) | Android Chrome | Android PWA |
| --- | --- | --- | --- | --- | --- |
| 1 | Settings shows version 1.1.5; an older installed app offers "Update" and keeps all data after updating | | | | |
| 1a | Home Screen app: after switching away and back (no reinstall), the "new version is ready" notice appears when a new version is live | | | | |
| 1b | Settings → "Check for updates" says "You have the latest version" when up to date, or offers "Update" when a new version is waiting | | | | |
| 2 | Barcode: camera opens with the rear lens, reads a real EAN-13/UPC-A, and the camera light goes off on close | | | | |
| 3 | Barcode: a known product loads from Open Food Facts with attribution; a second lookup works offline from the device | | | | |
| 4 | OCR: the photo picker opens the camera; photo orientation is correct (portrait and landscape) | | | | |
| 5 | OCR: the crop frame can be dragged by its corners and edges with a finger; Reset restores the full photo | | | | |
| 6 | OCR: Rotate, Zoom (pinch inside the zoom view) and Higher contrast work | | | | |
| 7 | OCR: a second and third photo can be added, replaced and removed; each keeps its own crop | | | | |
| 8 | OCR: **the bilingual Canadian label from the first iPhone test** shows separate English and French lists; the French list is not lost; nutrition and "Place. If cups lose their…" text appears under "Text left out" | | | | |
| 9 | OCR: cut-off words ("throsine") are highlighted with a suggestion, which changes nothing until tapped | | | | |
| 10 | OCR: "Contains", "May contain" and "lactose-free" lines appear under "Other label information", not in the list | | | | |
| 11 | OCR: "Ingredient list" / "Original text" switch works; the list is editable; the complete-list box is disabled while a cut-off word remains | | | | |
| 12 | OCR: no network request carries the photo (check that OCR still works in airplane mode once the OCR files have loaded) | | | | |
| 13 | Journal: log symptoms (several, with Bristol type, position, relief, medication, weight in kg and in lb) and a meal without a product | | | | |
| 14 | Journal: Day / Week / Month history, previous/next, trend bars and associations display correctly | | | | |
| 15 | Journal: JSON backup downloads; restoring the same file adds 0 entries and changes nothing | | | | |
| 16 | Journal: CSV opens in a spreadsheet app with accents intact | | | | |
| 17 | Journal: the clinician PDF opens, is Letter size and lists the chosen period | | | | |
| 18 | Journal: deleting an entry asks for confirmation | | | | |
| 19 | Settings: diet phase (elimination, reintroduction, personalization) and start date are saved; the phase never changes by itself | | | | |
| 20 | Offline: with the network off, the Food Guide, saved products and journal open | | | | |
| 21 | Portuguese: switching the language translates the scanner, OCR and journal screens | | | | |
| 22 | Scanner: a beer whose name says beer and whose list shows barley or malt is LIMIT (beer), with alcohol and carbonation tags | | | | |
| 23 | Scanner: lactose-free milk or yogurt listing lactase is EAT when nothing else is high-FODMAP; regular milk is AVOID | | | | |
| 24 | What Can I Cook?: typing "Chicken, salt, lime, paprika, rice" and tapping Add (or return) puts all five in the kitchen at once (chicken as Chicken breast, with "Change"), clears the field and scrolls to the recipes — no extra confirmation | | | | |
| 25 | What Can I Cook?: the same in Portuguese ("Frango, sal, limão, páprica, arroz"), and pasting a list with line breaks | | | | |
| 26 | What Can I Cook?: "See N recipes" scrolls to the results; "milk" asks regular or lactose-free and adds on tap; Add to meal planner and Add missing to grocery list work | | | | |
| 27 | What Can I Cook?: typing "Rice" lists rice varieties first, vinegar once, and rice flour/noodles under "Related products" | | | | |
| 28 | What Can I Cook?: the kitchen chips are still there after closing and reopening the Home Screen app, after an update, offline, and after switching language | | | | |
| 29 | **v1.1.4 iPhone failure**: type "Rice, chicken" and tap Add. The line says "Added to your kitchen: Rice (white), Chicken breast." and "My kitchen (2)" shows both. Repeat with "Chicken, rice", then type "Rice" and "Chicken" one after the other | | | | |
| 30 | Remove an ingredient (✕ on the chip, or tap it in "Browse all recipe ingredients"): the count, the "Added" line and the recipes update at once, and "Undo" puts it back | | | | |
| 31 | "Chicken, salt, lime, paprika, rice": "Ready with adaptations (3)" lists the chicken-and-rice plate first with an "Adapted" badge, "8 of 8 essential ingredients", "Using lime instead of lemon." and "Left out: carrots, spinach." | | | | |
| 32 | "View adapted recipe" shows the "Adapted recipe" notice, the list of changes, the method without the carrot and spinach steps and "(use lime instead of lemon)", and a link to the original recipe | | | | |
| 33 | Add the adapted plate to the meal planner: the Monday lunch slot says "… — adapted recipe", and its grocery list has lime, not lemon or carrots | | | | |
| 34 | "Basics I always have": untick Salt; recipes now show Salt as missing. Tick it again; the choice is still there after closing and reopening the app | | | | |
| 35 | The chicken-and-rice plate shows the new photo (sliced grilled chicken with rice and parsley on a dark plate), not the laptop/desk photo | | | | |
| 36 | No photo label ("Similar dish" / "Ilustrativa", "Representative photo" / "Foto ilustrativa") breaks across lines on the iPhone, on Recipes and on What Can I Cook? | | | | |
| 37 | **v1.1.6** Open any recipe (for example Brazilian cornmeal cake) in the Home Screen app and tap **Share** (top right, beside "All recipes"): the share sheet opens with the recipe name and link. Send it to yourself (Messages or WhatsApp); opening the link shows that recipe. Closing the sheet without choosing does nothing | | | | |
| 38 | **v1.1.7** Share a recipe (for example Brazilian cornmeal cake) to WhatsApp from the Portuguese app: before sending, the preview shows the cake photo and "Bolo de fubá — My FODMAP Kitchen", not the app logo. From the English app it shows "Brazilian cornmeal cake". Opening the link shows the recipe in your own language | | | | |

## Results

| Date | Device | OS / browser | Tester | Result |
| --- | --- | --- | --- | --- |
| | | | | Not yet tested on a physical device |
