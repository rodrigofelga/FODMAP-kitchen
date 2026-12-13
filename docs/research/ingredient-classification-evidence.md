# Ingredient classification — evidence and rules

This note explains how the product scanner classifies ingredients and products, and which evidence each rule rests on. The source IDs refer to `src/data/sources.ts`; the full research notes for the Food Guide are in `docs/research/fodmap-evidence-notes.md`.

**Limits.** No proprietary Monash app data was scraped or reproduced. The lexicon uses public Monash University publications (`M2026`, `MLIST`, `DA24`, `FLAV15`, `ALC18`, `ALC22`, `LABEL`), a clinical reference (`UTD`: Shepherd, Lomer & Gibson 2013), and secondary dietetic sources already cited by the Food Guide. Finished products are not laboratory-tested; the scanner assesses **ingredients**, and its EAT result says so. This is not clinical validation, and dietary accuracy is not complete.

## Evidence levels

| Level (`LexEvidence`) | Meaning | Can produce EAT? |
| --- | --- | --- |
| `serve` | A published low-FODMAP serve exists (Food Guide record) | yes |
| `listed` | Named as a FODMAP source, or as low-FODMAP, in a cited source | yes |
| `group` | Only food-group guidance (e.g. "oils are FODMAP-free" because they contain no carbohydrate) | yes, for `neutral` items |
| `unverified` | No FODMAP data found | **no** (never EAT; LIMIT or CHECK) |

`neutral` means "no FODMAP concern": water, salt, oils and fats, acids, raising agents, most additives, refined sugars without excess fructose, and starches. `uncertain` means the composition is not declared (natural flavour, spices, stock, generic "fibre", generic "vegetable protein"). It produces CHECK.

## Rules required by the specification

| Situation | Rule | Basis |
| --- | --- | --- |
| Garlic-infused oil vs garlic powder | Infused oil (no solids) → EAT; garlic in any solid form, powder, salt or extract → AVOID | FODMAPs are water-soluble and do not move into oil (`FLAV15`); garlic is a fructan source (`MLIST`, `UTD`) |
| Lactose-free milk vs regular milk | "lactose-free" / "sem lactose" / "sans lactose" claims on milk → EAT; milk, milk powder, whey, condensed milk, yoghurt → AVOID | Lactose is the FODMAP in milk (`MLIST`, `UTD`) |
| Soy protein vs whole soybeans | Soy protein isolate → EAT; whole soybeans, soy flour, edamame → AVOID; texturised soy protein → LIMIT; bare "soy" → CHECK | Monash: soy milk from soy protein is low, from whole beans is high (`DA24`) |
| Wheat starch vs wheat flour | Wheat/rye/barley flour, semolina, couscous → AVOID; wheat starch, malt, spelt, gluten → LIMIT (refined or variable; not verified as low) | Fructans are in the grain; refined fractions vary |
| Glucose syrup vs HFCS | Glucose syrup, dextrose, maltodextrin → EAT (glucose has no excess fructose); HFCS / glucose-fructose syrup, agave, honey, fructose → AVOID | Excess fructose (`MLIST`, `UTD`) |
| Source declarations | "glucose syrup (wheat)", "lecithin (soy)", "vegetable oil (corn, canola and/or soybean)" — the parenthesised source of a **refined** ingredient (sugars, starches, lecithin, oils) is shown, not classified | Refined fractions do not carry the source's FODMAPs in meaningful amounts |
| Natural flavouring vs declared garlic/onion | "natural flavour(s)", "aroma natural", "arômes naturels", "spices", "seasoning" without contents → CHECK; declared garlic/onion → AVOID; a seasoning with declared contents is classified from its contents | Undeclared composition may include garlic/onion (`LABEL`) |
| Ingredient list vs precautionary statements | "May contain…", "Contains: soy", "Pode conter…", "Alérgicos: …", "Peut contenir…" are separated and shown but never analysed | They are allergen statements, not ingredients |
| Polyols | Sorbitol (E420), mannitol (E421), xylitol (E967), maltitol (E965), isomalt (E953), lactitol (E966) → AVOID; erythritol and polydextrose → LIMIT | `MLIST`, `UTD`; erythritol is poorly studied |
| Fibres and prebiotics | Inulin, chicory root fibre, FOS, GOS → AVOID; guar/acacia/other gums → LIMIT (dose-dependent) | `LABEL`, `UTD` |
| Legumes | Beans, lentils, chickpeas, peas → AVOID; "green beans", "vanilla bean", "cocoa bean", "coffee bean" are matched as their own entries first | Longest-match rule prevents false legume matches |
| "All ingredients acceptable" | The product is EAT only if the list is complete, every ingredient is recognised, nothing is fuzzy-matched, nothing is uncertain, and nothing is LIMIT/AVOID. The wording says quantities are unknown and the product is not tested | Specification: do not assume low-FODMAP from individually acceptable ingredients |
| Nutrition scores, "gluten-free", marketing claims | Ignored for classification (they are not FODMAP evidence) | Gluten-free ≠ low-FODMAP |
| Purpose notes | "(preserves freshness)", "(for colour)", "(conservante)" are ignored | They describe a function, not an ingredient |
| Composite foods with declared contents | "granola (oats, sugar, canola oil)" is classified from its contents; undeclared "granola" or "muesli" uses the Food Guide record (AVOID) | Declared contents are more specific than the generic record |
| Alcohol as an ingredient | "alcohol" / "álcool" / "alcool" alone → CHECK unless the product category identifies the drink type | FODMAP content depends on the drink (`ALC18`) |
| Low-FODMAP certification label on Open Food Facts | Shown as crowd-sourced information only; it does not change the verdict | Not verifiable from the data |

## Drinks

The ingredient list of a fermented or distilled drink does not reflect its FODMAP content (fermentation consumes sugars). These categories use the Food Guide record (`categoryFood`) instead:

| OFF category | Verdict | Food Guide record / note |
| --- | --- | --- |
| `en:beers` (regular) | LIMIT | `beer`: reported low by a secondary source quoting Monash app data, no published ml serve (`ALC22`) |
| non-alcoholic, wheat, fruit, flavoured beers | CHECK | Data cover regular beer only |
| `en:wines` | LIMIT | `red-wine` / `white-wine`: ~150 ml low per a secondary source; red wine high above 250 ml (`ALC18`) |
| dessert / sweet / fortified wines | AVOID | `sticky-wine` |
| ciders | AVOID | `cider`: untested, potentially high (excess fructose) |
| rums | AVOID | `rum` (Monash) |
| vodka, gin, whisky, brandy | LIMIT | 30 ml low per a secondary source |
| tequila | CHECK | Published reports conflict |

Carbonated soft drinks are classified by their ingredients (a diet cola with non-polyol sweeteners can be EAT). Carbonation, caffeine and alcohol appear as **Other potential digestive triggers**, separately from the FODMAP verdict.

## Other potential digestive triggers

| Trigger | Detected from |
| --- | --- |
| Alcohol | alcoholic-beverage categories; "alcohol", "ethanol", spirits |
| Caffeine | caffeine, coffee, tea, guarana, cola categories |
| Carbonation | "carbonated water", carbon dioxide (E290), soda/sparkling categories |
| Acidity | Food Guide records that carry it (e.g. orange juice); citric and other acids used as additives are not treated as triggers |
| Chilli / capsaicin | chilli, jalapeño, cayenne, habanero, chipotle, capsaicin, pimenta calabresa/malagueta |
| High fat | `fat_100g` > 17.5 g (UK "high fat" front-of-pack threshold) |

## Language coverage

Ingredient terms are recognised in English, Portuguese and French (accents ignored). The interface is English and Brazilian Portuguese. E/INS numbers are recognised with the "E" or "INS" prefix ("E420", "E-420", "INS 420"), and as a bare number when it is the whole ingredient ("sweetener (420)").

## Known limitations

- The lexicon covers common packaged-food ingredients, not every ingredient. Unknown words produce CHECK, never EAT.
- Quantities are not on labels, so dose-dependent ingredients give LIMIT without a serve.
- OCR errors can change words; approximate matches are flagged and block EAT, and the user must confirm OCR text.
- Open Food Facts data are crowd-sourced and can be out of date or incomplete. Lists flagged "to be completed" are treated as incomplete (CHECK).
- Bilingual labels may list the same ingredient twice; this does not change the verdict.
