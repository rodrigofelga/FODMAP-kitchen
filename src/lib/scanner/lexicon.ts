import type { SourceId } from '../../data/sources';
import type { FoodStatus, Trigger } from '../../data/foods';

/**
 * Ingredient-label lexicon for the product scanner (English, Brazilian
 * Portuguese, French).
 *
 * The Food Guide (src/data/foods.ts) stays the authoritative classification
 * for foods. This lexicon adds the label vocabulary the guide does not hold —
 * additives, syrups, polyols, starches, flavourings, E/INS codes — and
 * context-specific phrases such as "garlic-infused oil" vs "garlic powder".
 * Entries with `food` take their status and evidence from that Food Guide
 * record, so the two never disagree.
 *
 * Status meanings for a label ingredient:
 *   eat       no FODMAP concern identified for this ingredient
 *   limit     dose-dependent or processing-dependent; quantity on a label is unknown
 *   avoid     a commonly restricted high-FODMAP ingredient during elimination
 *   uncertain composition not declared (e.g. "natural flavour", "spices") or the
 *             term is ambiguous (e.g. "soy" alone); the product cannot be EAT
 *   neutral   not a carbohydrate source (water, salt, oils, acids, minerals)
 *
 * Evidence: 'listed' = named in a cited Monash/clinical source; 'serve' = with a
 * published serve; 'group' = follows from food-group guidance only; 'unverified'
 * = no FODMAP data found, cautious classification.
 * Terms are matched as whole normalised words (never naive substrings).
 */

export type LexStatus = FoodStatus | 'uncertain' | 'neutral';
export type FodmapGroup = 'fructans' | 'gos' | 'lactose' | 'fructose' | 'sorbitol' | 'mannitol' | 'polyols';
export type LexEvidence = 'listed' | 'serve' | 'group' | 'unverified';
export type LexNote =
  | 'fructans'
  | 'gos'
  | 'lactose'
  | 'fructose'
  | 'polyol'
  | 'noCarb'
  | 'sugar'
  | 'starch'
  | 'refinedStarch'
  | 'sweetener'
  | 'composite'
  | 'ambiguous'
  | 'dose'
  | 'lactoseFree'
  | 'infusedOil'
  | 'soyProtein'
  | 'fibre'
  | 'plainProtein'
  | 'drinkType'
  | 'guide';

export interface LexEntry {
  id: string;
  en: string;
  pt: string;
  status: LexStatus;
  evidence: LexEvidence;
  groups: FodmapGroup[];
  note: LexNote;
  terms: string[];
  /** E-number / INS digits (e.g. '420', '150d'). */
  codes?: string[];
  sources?: SourceId[];
  trigger?: Trigger;
  /** Food Guide record that sets status and evidence. */
  food?: string;
  /** A refined ingredient: a parenthesised source such as "(wheat)" or "(soy)" is a source declaration, not a separate ingredient. */
  refined?: boolean;
  /** A food made of other ingredients (e.g. granola): when the label declares its contents, those decide its status. */
  container?: boolean;
}

type Row = [id: string, en: string, pt: string, status: LexStatus, evidence: LexEvidence, groups: string, note: LexNote, terms: string, extra?: Partial<LexEntry>];

const FRUCT: SourceId[] = ['MLIST', 'UTD'];
const LBL: SourceId[] = ['LABEL', 'UTD'];

const ROWS: Row[] = [
  // ---- Fructans: garlic, onion and relatives (solids) ----
  ['garlic', 'Garlic (any solid form)', 'Alho (qualquer forma sólida)', 'avoid', 'listed', 'fructans', 'fructans',
    'garlic|garlic powder|dehydrated garlic|dried garlic|garlic granule|granulated garlic|garlic salt|garlic extract|garlic puree|minced garlic|roasted garlic|alho|alho em po|alho desidratado|alho granulado|alho frito|sal de alho|extrato de alho|pasta de alho|ail|poudre d ail|ail en poudre|ail deshydrate|ail semoule|sel d ail|extrait d ail', { sources: FRUCT }],
  ['onion', 'Onion (any solid form)', 'Cebola (qualquer forma sólida)', 'avoid', 'listed', 'fructans', 'fructans',
    'onion|onion powder|dehydrated onion|dried onion|onion flake|onion extract|onion salt|minced onion|fried onion|cebola|cebola em po|cebola desidratada|cebola frita|extrato de cebola|oignon|poudre d oignon|oignon en poudre|oignon deshydrate|sel d oignon|oignon frit', { sources: FRUCT }],
  ['leek', 'Leek', 'Alho-poró', 'avoid', 'listed', 'fructans', 'fructans', 'leek|alho poro|poireau', { sources: FRUCT }],
  ['shallot', 'Shallot', 'Chalota / echalota', 'avoid', 'listed', 'fructans', 'fructans', 'shallot|chalota|echalota|echalote', { sources: FRUCT }],
  ['garlic-oil', 'Garlic-infused oil', 'Óleo/azeite infusionado com alho', 'eat', 'listed', '', 'infusedOil',
    'garlic infused oil|garlic infused olive oil|oil infused with garlic|olive oil infused with garlic|azeite infusionado com alho|oleo infusionado com alho|azeite aromatizado com alho|huile infusee a l ail|huile aromatisee a l ail|huile d olive aromatisee a l ail', { sources: ['FLAV15'] }],
  ['onion-oil', 'Onion-infused oil', 'Óleo infusionado com cebola', 'eat', 'group', '', 'infusedOil',
    'onion infused oil|oil infused with onion|azeite infusionado com cebola|oleo infusionado com cebola|huile infusee a l oignon', { sources: ['FLAV15'] }],

  // ---- Fructans: grains ----
  ['wheat', 'Wheat flour / wheat', 'Farinha de trigo / trigo', 'avoid', 'listed', 'fructans', 'fructans',
    'wheat|wheat flour|enriched wheat flour|enriched flour|whole wheat flour|wholemeal wheat flour|wholemeal flour|whole grain wheat|durum wheat|durum wheat semolina|semolina|bulgur|couscous|farinha de trigo|farinha de trigo enriquecida|farinha de trigo integral|trigo|trigo integral|semola de trigo|semolina de trigo|farine de ble|farine de ble entier|ble|ble entier|ble dur|semoule de ble|semoule de ble dur', { sources: FRUCT }],
  ['rye', 'Rye', 'Centeio', 'avoid', 'listed', 'fructans', 'fructans', 'rye|rye flour|triticale|farinha de triticale|centeio|farinha de centeio|seigle|farine de seigle', { sources: FRUCT }],
  ['barley', 'Barley', 'Cevada', 'avoid', 'listed', 'fructans', 'fructans', 'barley|barley flour|pearl barley|cevada|farinha de cevada|orge|farine d orge|orge perle', { sources: FRUCT }],
  ['malt', 'Malt / malt extract', 'Malte / extrato de malte', 'limit', 'group', 'fructans', 'dose',
    'malt|malt extract|barley malt|barley malt extract|malted barley|malted barley flour|malte|extrato de malte|malte de cevada|cevada maltada|malt d orge|extrait de malt|orge maltee'],
  ['spelt', 'Spelt', 'Espelta', 'limit', 'group', 'fructans', 'dose', 'spelt|spelt flour|espelta|farinha de espelta|epeautre|farine d epeautre'],
  ['wheat-starch', 'Wheat starch', 'Amido de trigo', 'limit', 'group', 'fructans', 'refinedStarch', 'wheat starch|amido de trigo|amidon de ble', { refined: true }],
  ['gluten', 'Wheat gluten (protein)', 'Glúten de trigo (proteína)', 'limit', 'group', 'fructans', 'refinedStarch', 'gluten|wheat gluten|vital wheat gluten|gluten de trigo|gluten de ble'],
  ['inulin', 'Inulin / chicory root / FOS', 'Inulina / raiz de chicória / FOS', 'avoid', 'listed', 'fructans', 'fructans',
    'inulin|chicory|chicory root|chicory root fiber|chicory root fibre|chicory fiber|chicory fibre|chicory root extract|oligofructose|fructooligosaccharide|fructo oligosaccharide|fos|inulina|raiz de chicoria|fibra de chicoria|chicoria|frutooligossacarideo|fruto oligossacarideo|oligofrutose|inuline|chicoree|racine de chicoree|fibre de chicoree|fructo oligosaccharide|oligofructose', { sources: LBL }],
  ['gos', 'Galacto-oligosaccharides (GOS)', 'Galacto-oligossacarídeos (GOS)', 'avoid', 'listed', 'gos', 'gos', 'galacto oligosaccharide|galactooligosaccharide|gos|galacto oligossacarideo|galactooligossacarideo', { sources: ['UTD'] }],

  // ---- GOS: legumes ----
  ['legumes', 'Beans, lentils, chickpeas, peas', 'Feijões, lentilhas, grão-de-bico, ervilhas', 'avoid', 'listed', 'gos,fructans', 'gos',
    'bean|kidney bean|black bean|navy bean|baked bean|pinto bean|white bean|haricot bean|lentil|red lentil|green lentil|chickpea|chick pea|chickpea flour|gram flour|besan|split pea|pea|green pea|feijao|feijao preto|feijao carioca|feijao branco|lentilha|grao de bico|farinha de grao de bico|ervilha|ervilha seca|haricot|haricot rouge|haricot noir|haricot blanc|lentille|pois chiche|farine de pois chiche|pois|petit pois|pois casse', { sources: ['UTD', 'MLIST'] }],
  ['soybean', 'Whole soybeans / soy flour', 'Soja em grão / farinha de soja', 'avoid', 'listed', 'gos', 'gos',
    'soybean|soy bean|soya bean|whole soybean|soy flour|soya flour|grao de soja|soja em grao|farinha de soja|feve de soja|graine de soja|farine de soja|edamame', { sources: ['DA24', 'UTD'] }],
  ['soy-protein', 'Soy protein (isolate)', 'Proteína de soja (isolada)', 'eat', 'listed', '', 'soyProtein',
    'soy protein|soya protein|isolat de proteine de soya|proteine de soya|soy protein isolate|isolated soy protein|soya protein isolate|proteina de soja|proteina isolada de soja|isolado proteico de soja|proteine de soja|isolat de proteine de soja|proteine de soja isolee', { sources: ['DA24'] }],
  ['tvp', 'Textured soy protein', 'Proteína texturizada de soja', 'limit', 'unverified', 'gos', 'dose', 'textured soy protein|textured vegetable protein|tvp|proteina texturizada de soja|proteina de soja texturizada|pts|proteine de soja texturee'],
  ['soy', 'Soy (form not stated)', 'Soja (forma não informada)', 'uncertain', 'unverified', 'gos', 'ambiguous', 'soy|soya|soja'],
  ['soy-milk', 'Soy beverage (protein or whole bean not stated)', 'Bebida de soja (proteína ou grão não informado)', 'uncertain', 'listed', 'gos', 'ambiguous',
    'soy milk|soya milk|soy beverage|soy drink|soya drink|bebida de soja|extrato de soja|leite de soja|boisson au soja|boisson de soja|lait de soja', { sources: ['DA24'] }],
  ['pea-protein', 'Pea protein', 'Proteína de ervilha', 'limit', 'unverified', 'gos', 'dose', 'pea protein|pea protein isolate|proteina de ervilha|proteina isolada de ervilha|proteine de pois'],
  ['soy-lecithin', 'Lecithin (soy / sunflower)', 'Lecitina (soja / girassol)', 'neutral', 'group', '', 'noCarb',
    'lecithin|soy lecithin|soya lecithin|sunflower lecithin|lecitina|lecitina de soja|lecitina de girassol|lecithine|lecithine de soja|lecithine de tournesol', { codes: ['322'], refined: true }],

  // ---- Excess fructose ----
  ['honey', 'Honey', 'Mel', 'avoid', 'listed', 'fructose', 'fructose', 'honey|mel|miel', { sources: ['UTD', 'MLIST'] }],
  ['agave', 'Agave syrup', 'Xarope de agave', 'avoid', 'listed', 'fructose', 'fructose', 'agave|agave syrup|agave nectar|xarope de agave|nectar de agave|sirop d agave', { sources: ['PROC', 'UTD'] }],
  ['hfcs', 'High-fructose / glucose-fructose syrup', 'Xarope de frutose / glicose-frutose', 'avoid', 'listed', 'fructose', 'fructose',
    'high fructose corn syrup|hfcs|glucose fructose syrup|fructose glucose syrup|isoglucose|fructose syrup|xarope de glicose frutose|xarope de frutose|xarope de frutose e glicose|xarope de milho rico em frutose|xarope de milho com alto teor de frutose|sirop de glucose fructose|sirop de fructose glucose|sirop de fructose|sirop de mais a haute teneur en fructose', { sources: ['UTD', 'LABEL'], refined: true }],
  ['fructose', 'Fructose', 'Frutose', 'avoid', 'listed', 'fructose', 'fructose', 'fructose|crystalline fructose|frutose|frutose cristalina', { sources: ['PROC', 'UTD'] }],
  ['apple', 'Apple / apple juice or concentrate', 'Maçã / suco ou concentrado de maçã', 'avoid', 'listed', 'fructose,sorbitol', 'fructose',
    'apple|apple juice|apple juice concentrate|concentrated apple juice|apple concentrate|apple puree|apple powder|dried apple|maca|suco de maca|suco concentrado de maca|concentrado de maca|pure de maca|polpa de maca|pomme|jus de pomme|jus de pomme concentre|concentre de pomme|puree de pomme', { sources: ['UTD', 'LABEL'] }],
  ['pear', 'Pear / pear juice or concentrate', 'Pera / suco ou concentrado de pera', 'avoid', 'listed', 'fructose,sorbitol', 'fructose',
    'pear|pear juice|pear juice concentrate|concentrated pear juice|pear concentrate|pera|suco de pera|concentrado de pera|poire|jus de poire|concentre de poire', { sources: ['UTD', 'LABEL'] }],
  ['mango', 'Mango', 'Manga', 'avoid', 'listed', 'fructose', 'fructose', 'mango|mango puree|mango juice|manga|polpa de manga|mangue|puree de mangue', { sources: ['UTD'] }],
  ['dried-fruit', 'Dried fruit (raisins, dates, figs, prunes)', 'Frutas secas (uva-passa, tâmara, figo, ameixa seca)', 'avoid', 'listed', 'fructose,fructans,sorbitol', 'fructose',
    'raisin|sultana|date|date paste|dried fig|fig|prune|dried fruit|uva passa|passa|tamara|figo|figo seco|ameixa seca|fruta seca|raisin sec|datte|figue|figue seche|pruneau|fruit sec', { sources: ['MLIST'] }],
  ['fruit-juice', 'Fruit juice concentrate (fruit not stated)', 'Suco concentrado de fruta (fruta não informada)', 'uncertain', 'unverified', 'fructose,sorbitol', 'composite',
    'fruit juice concentrate|concentrated fruit juice|fruit juice|fruit concentrate|fruit puree|suco de fruta|suco de fruta concentrado|suco concentrado de fruta|jus de fruit|jus de fruits|jus de fruits concentre|concentre de fruits'],
  ['stonefruit', 'Stone fruits, watermelon, cherries, blackberries', 'Frutas de caroço, melancia, cereja, amora', 'avoid', 'listed', 'fructose,sorbitol,mannitol', 'fructose',
    'cherry|apricot|peach|nectarine|plum|watermelon|blackberry|cereja|damasco|pessego|nectarina|ameixa|melancia|amora|cerise|abricot|peche|nectarine|prune|pasteque|mure', { sources: ['UTD'] }],

  // ---- Lactose ----
  ['milk', 'Milk / milk powder / milk solids', 'Leite / leite em pó / sólidos de leite', 'avoid', 'listed', 'lactose', 'lactose',
    'milk|whole milk|skim milk|skimmed milk|semi skimmed milk|partly skimmed milk|reduced fat milk|milk powder|skim milk powder|skimmed milk powder|whole milk powder|nonfat dry milk|nonfat milk|dry milk|dried milk|milk solid|milk ingredient|modified milk ingredient|leite|leite integral|leite desnatado|leite semidesnatado|leite em po|leite em po integral|leite em po desnatado|leite fluido|solidos de leite|lait|lait entier|lait ecreme|lait demi ecreme|lait en poudre|lait ecreme en poudre|lait entier en poudre|poudre de lait|substances laitieres modifiees|ingredients du lait modifies', { sources: ['UTD', 'MLIST'] }],
  ['whey', 'Whey / whey powder', 'Soro de leite', 'avoid', 'listed', 'lactose', 'lactose',
    'whey|whey powder|sweet whey|dried whey|whey solid|whey protein concentrate|soro de leite|soro de leite em po|concentrado proteico de soro de leite|lactoserum|petit lait|poudre de lactoserum|concentre de proteines de lactoserum', { sources: ['UTD'] }],
  ['whey-isolate', 'Whey protein isolate', 'Proteína isolada do soro de leite', 'limit', 'group', 'lactose', 'dose', 'whey protein isolate|isolado proteico de soro de leite|proteina isolada do soro do leite|isolat de proteines de lactoserum'],
  ['lactose', 'Lactose', 'Lactose', 'avoid', 'listed', 'lactose', 'lactose', 'lactose|lactosa', { sources: ['UTD'] }],
  ['condensed-milk', 'Condensed / evaporated milk', 'Leite condensado / evaporado', 'avoid', 'listed', 'lactose', 'lactose',
    'condensed milk|sweetened condensed milk|evaporated milk|leite condensado|leite evaporado|lait concentre|lait concentre sucre|lait concentre non sucre', { sources: ['UTD'] }],
  ['yogurt', 'Yogurt (regular)', 'Iogurte (comum)', 'avoid', 'listed', 'lactose', 'lactose', 'yogurt|yoghurt|yogurt powder|iogurte|iogurte em po|yaourt|yogourt', { food: 'yogurt-regular' }],
  ['buttermilk', 'Buttermilk', 'Leitelho', 'avoid', 'group', 'lactose', 'lactose', 'buttermilk|buttermilk powder|leitelho|babeurre'],
  ['lactose-free-milk', 'Lactose-free milk', 'Leite sem lactose', 'eat', 'listed', '', 'lactoseFree',
    'lactose free milk|milk lactose free|lactose free skim milk|lactose free milk powder|leite sem lactose|leite zero lactose|leite em po sem lactose|lait sans lactose|lait delactose', { sources: ['MLIST'] }],
  ['lactase', 'Lactase enzyme', 'Enzima lactase', 'neutral', 'group', '', 'noCarb', 'lactase|lactase enzyme|enzima lactase'],
  ['processing', 'Processing note', 'Nota de processamento', 'neutral', 'group', '', 'noCarb', 'processed with alkali|dutch processed|dutched|alkalized|with germ removed|degermed|degerminated|alcalinizado|tratado com alcali|degerminado|traite aux alcalis|degerme'],
  ['enzymes', 'Enzymes and flour treatment agents', 'Enzimas e melhoradores de farinha', 'neutral', 'group', '', 'noCarb', 'enzyme|enzymes|microbial enzymes|amylase|fungal amylase|protease|xylanase|rennet|microbial rennet|enzima|enzimas|amilase|coalho|coagulante|presure|azodicarbonamide|azodicarbonamida|l cysteine|l cysteine hydrochloride|cysteine|cisteina|l cisteina', { codes: ['920', '1100'] }],
  ['cream', 'Cream', 'Creme de leite', 'limit', 'group', 'lactose', 'dose', 'cream|heavy cream|whipping cream|sour cream|creme de leite|nata|creme|creme fraiche|creme epaisse', { food: 'cream-regular' }],
  ['milk-chocolate', 'Milk chocolate', 'Chocolate ao leite', 'limit', 'group', 'lactose', 'dose', 'milk chocolate|white chocolate|chocolate ao leite|chocolate branco|chocolat au lait|chocolat blanc'],
  ['butter', 'Butter / milk fat', 'Manteiga / gordura do leite', 'eat', 'listed', '', 'noCarb',
    'butter|butterfat|butter oil|milk fat|milkfat|anhydrous milk fat|ghee|manteiga|gordura de leite|gordura lactea|manteiga clarificada|beurre|matiere grasse laitiere|matiere grasse lactique|beurre concentre', { food: 'butter' }],
  ['casein', 'Casein / caseinate / milk protein', 'Caseína / caseinato / proteína do leite', 'eat', 'group', '', 'plainProtein',
    'casein|caseinate|sodium caseinate|calcium caseinate|milk protein|milk protein isolate|caseina|caseinato|caseinato de sodio|proteina do leite|proteina lactea|caseine|caseinate de sodium|proteines de lait|proteine de lait'],
  ['milk-protein-concentrate', 'Milk protein concentrate', 'Concentrado proteico de leite', 'limit', 'group', 'lactose', 'dose', 'milk protein concentrate|concentrado proteico de leite|concentre de proteines de lait'],
  ['cheese', 'Cheese (type not stated)', 'Queijo (tipo não informado)', 'limit', 'group', 'lactose', 'dose', 'cheese|cheese powder|processed cheese|queijo|queijo em po|queijo processado|fromage|fromage fondu|poudre de fromage'],
  ['hard-cheese', 'Hard / aged cheese', 'Queijo duro / curado', 'eat', 'listed', '', 'guide', 'cheddar|cheddar cheese|parmesan|parmesan cheese|parmigiano|grana padano|swiss cheese|emmental|gruyere|queijo parmesao|parmesao|queijo cheddar|queijo prato|cheddar|parmesan|emmental|comte', { food: 'hard-cheeses' }],
  ['mozzarella', 'Mozzarella', 'Muçarela', 'limit', 'listed', 'lactose', 'guide', 'mozzarella|mozzarella cheese|mussarela|mucarela|queijo mussarela', { food: 'mozzarella' }],

  // ---- Polyols ----
  ['sorbitol', 'Sorbitol', 'Sorbitol', 'avoid', 'listed', 'sorbitol,polyols', 'polyol', 'sorbitol|sorbitol syrup|xarope de sorbitol|sirop de sorbitol|sorbitol liquido', { codes: ['420'], sources: LBL }],
  ['mannitol', 'Mannitol', 'Manitol', 'avoid', 'listed', 'mannitol,polyols', 'polyol', 'mannitol|manitol', { codes: ['421'], sources: LBL }],
  ['xylitol', 'Xylitol', 'Xilitol', 'avoid', 'listed', 'polyols', 'polyol', 'xylitol|xilitol', { codes: ['967'], sources: LBL }],
  ['maltitol', 'Maltitol', 'Maltitol', 'avoid', 'listed', 'polyols', 'polyol', 'maltitol|maltitol syrup|xarope de maltitol|sirop de maltitol', { codes: ['965'], sources: LBL }],
  ['isomalt', 'Isomalt', 'Isomalte', 'avoid', 'listed', 'polyols', 'polyol', 'isomalt|isomalte', { codes: ['953'], sources: LBL }],
  ['lactitol', 'Lactitol', 'Lactitol', 'avoid', 'listed', 'polyols', 'polyol', 'lactitol', { codes: ['966'], sources: LBL }],
  ['polyol', 'Sugar alcohols / polyols (not specified)', 'Polióis (não especificados)', 'avoid', 'listed', 'polyols', 'polyol', 'sugar alcohol|polyol|poliol|edulcorant polyol', { sources: LBL }],
  ['erythritol', 'Erythritol', 'Eritritol', 'limit', 'unverified', 'polyols', 'dose', 'erythritol|eritritol|erythritol', { codes: ['968'] }],
  ['polydextrose', 'Polydextrose', 'Polidextrose', 'limit', 'unverified', '', 'fibre', 'polydextrose|polidextrose', { codes: ['1200'] }],

  // ---- Sugars and syrups ----
  ['sugar', 'Sugar / sucrose', 'Açúcar / sacarose', 'eat', 'listed', '', 'sugar',
    'sugar|cane sugar|raw sugar|brown sugar|icing sugar|powdered sugar|evaporated cane juice|sucrose|beet sugar|acucar|acucar refinado|acucar cristal|acucar mascavo|acucar demerara|acucar de confeiteiro|acucar invertido parcialmente|sacarose|sucre|sucre de canne|sucre roux|sucre glace|saccharose|cassonade', { food: 'sugar' }],
  ['glucose', 'Glucose / dextrose / glucose syrup / maltodextrin', 'Glicose / dextrose / xarope de glicose / maltodextrina', 'eat', 'group', '', 'sugar',
    'glucose|dextrose|dextrose monohydrate|glucose syrup|dried glucose syrup|glucose syrup solid|corn syrup|corn syrup solid|maltodextrin|glicose|dextrose|xarope de glicose|xarope de milho|maltodextrina|glucose|sirop de glucose|sirop de glucose deshydrate|maltodextrine', { refined: true }],
  ['invert-sugar', 'Invert sugar', 'Açúcar invertido', 'limit', 'unverified', 'fructose', 'dose', 'invert sugar|invert syrup|inverted sugar syrup|invert sugar syrup|acucar invertido|xarope de acucar invertido|sucre inverti|sirop de sucre inverti'],
  ['molasses', 'Molasses / treacle', 'Melaço', 'limit', 'unverified', 'fructose', 'dose', 'molasses|treacle|melaco|melasse'],
  ['maple', 'Maple syrup', 'Xarope de bordo', 'eat', 'listed', '', 'sugar', 'maple syrup|xarope de bordo|xarope de maple|sirop d erable', { food: 'maple-syrup' }],
  ['rice-syrup', 'Rice malt syrup', 'Xarope de arroz', 'eat', 'listed', '', 'sugar', 'rice malt syrup|brown rice syrup|rice syrup|xarope de arroz|sirop de riz', { food: 'rice-malt-syrup' }],
  ['caramel', 'Caramel', 'Caramelo', 'eat', 'group', '', 'sugar', 'caramel|caramelo'],
  ['sweetener', 'Non-polyol sweetener (sucralose, aspartame, stevia…)', 'Adoçante não poliol (sucralose, aspartame, estévia…)', 'eat', 'group', '', 'sweetener',
    'sucralose|aspartame|acesulfame|acesulfame k|acesulfame potassium|acessulfame|acessulfame de potassio|acesulfame de potassium|acesulfame potassique|saccharin|sodium saccharin|sacarina|saccharine|cyclamate|sodium cyclamate|ciclamato|ciclamato de sodio|stevia|steviol glycoside|stevia extract|stevia leaf extract|reb a|rebaudioside a|glicosideo de esteviol|extrato de stevia|estevia|glycoside de steviol|monk fruit|monk fruit extract|luo han guo|neotame|advantame',
    { codes: ['950', '951', '952', '954', '955', '960', '961', '969'] }],

  // ---- Starches and grains ----
  ['starch', 'Corn, potato, tapioca or rice starch / modified starch', 'Amido de milho, batata, mandioca ou arroz / amido modificado', 'eat', 'listed', '', 'starch',
    'starch|corn starch|cornstarch|maize starch|potato starch|tapioca|tapioca starch|tapioca flour|rice starch|modified starch|modified corn starch|modified food starch|modified potato starch|modified tapioca starch|pea starch|amido|amido de milho|amido de batata|fecula de batata|amido de mandioca|fecula de mandioca|polvilho|polvilho doce|polvilho azedo|amido de arroz|amido modificado|amido de milho modificado|amidon|amidon de mais|fecule de mais|fecule|fecule de pomme de terre|amidon de pomme de terre|amidon de tapioca|amidon de riz|amidon modifie|amidon de mais modifie',
    { codes: ['1404', '1410', '1412', '1413', '1414', '1420', '1422', '1440', '1442', '1450', '1451'], sources: ['MLIST'], refined: true }],
  ['rice', 'Rice / rice flour', 'Arroz / farinha de arroz', 'eat', 'listed', '', 'starch', 'rice|white rice|brown rice|rice flour|brown rice flour|arroz|arroz branco|arroz integral|farinha de arroz|creme de arroz|riz|riz blanc|farine de riz', { food: 'rice-white' }],
  ['corn', 'Corn / maize / cornmeal', 'Milho / fubá', 'eat', 'listed', '', 'starch', 'corn|maize|corn flour|cornmeal|whole grain corn|degermed corn|corn masa|masa harina|milho|farinha de milho|fuba|flocos de milho|canjica|mais|farine de mais|semoule de mais', { food: 'cornmeal' }],
  ['oats', 'Oats', 'Aveia', 'limit', 'serve', 'fructans,gos', 'guide', 'oat|oats|rolled oat|oat flake|oat flour|whole grain oat|aveia|flocos de aveia|farinha de aveia|farelo de aveia|avoine|flocon d avoine|farine d avoine', { food: 'oats-rolled' }],
  ['oat-drink', 'Oat beverage', 'Bebida de aveia', 'limit', 'serve', 'fructans,gos', 'guide', 'oat milk|oat drink|oat beverage|bebida de aveia|bebida vegetal de aveia|boisson a l avoine|boisson d avoine', { food: 'oat-milk' }],
  ['quinoa', 'Quinoa', 'Quinoa', 'eat', 'listed', '', 'guide', 'quinoa|quinoa flour|farinha de quinoa|farine de quinoa', { food: 'quinoa' }],
  ['other-gf-grains', 'Buckwheat, millet, sorghum, teff', 'Trigo-sarraceno, painço, sorgo, teff', 'eat', 'listed', '', 'starch', 'buckwheat|buckwheat flour|millet|sorghum|sorghum flour|teff|trigo sarraceno|painco|sorgo|teff|sarrasin|farine de sarrasin|millet|sorgho', { sources: ['MLIST', 'GR'] }],
  ['potato', 'Potato', 'Batata', 'eat', 'listed', '', 'guide', 'potato|potato flake|dehydrated potato|batata|batata desidratada|pomme de terre|flocon de pomme de terre', { food: 'potatoes' }],

  // ---- Fats and oils ----
  ['oil', 'Vegetable oils and fats', 'Óleos e gorduras vegetais', 'neutral', 'listed', '', 'noCarb',
    'oil|vegetable oil|canola oil|rapeseed oil|sunflower oil|high oleic sunflower oil|palm oil|palm kernel oil|palm fat|olive oil|extra virgin olive oil|soybean oil|soy oil|corn oil|coconut oil|cottonseed oil|safflower oil|avocado oil|sesame oil|peanut oil|vegetable fat|shortening|hydrogenated vegetable oil|oleo|oleo vegetal|oleo de soja|oleo de canola|oleo de girassol|oleo de palma|oleo de milho|oleo de coco|oleo de algodao|gordura vegetal|gordura vegetal hidrogenada|gordura de palma|azeite|azeite de oliva|azeite extra virgem|huile|huile vegetale|huile de colza|huile de tournesol|huile de palme|huile d olive|huile d olive vierge extra|huile de coco|huile de soja|huile de mais|graisse vegetale|matiere grasse vegetale',
    { sources: ['MLIST'], refined: true }],
  ['granola', 'Granola / muesli', 'Granola / muesli', 'avoid', 'listed', 'fructans', 'guide', 'granola|muesli|granola cluster', { food: 'wheat-cereals', container: true, sources: ['M2026', 'MLIST'] }],
  ['cultures', 'Bacterial cultures', 'Culturas bacterianas (fermentos)', 'neutral', 'group', '', 'noCarb',
    'culture|bacterial culture|active culture|live culture|active bacterial culture|live and active culture|lactic culture|yogurt culture|probiotic culture|lactic acid bacteria|bifidobacterium|bifidobacterium lactis|bifidus|lactobacillus|lactobacillus acidophilus|lactobacillus bulgaricus|lactobacillus casei|streptococcus thermophilus|fermento lacteo|fermento latico|fermentos laticos|fermentos lacteos|cultura lactica|cultura bacteriana|cultura probiotica|ferment lactique|culture bacterienne|culture lactique'],
  ['margarine', 'Margarine', 'Margarina', 'limit', 'listed', '', 'guide', 'margarine|margarina', { food: 'margarine' }],

  // ---- No carbohydrate / minor technical ingredients ----
  ['water', 'Water', 'Água', 'neutral', 'listed', '', 'noCarb', 'water|filtered water|purified water|spring water|agua|agua filtrada|agua potavel|eau|eau de source'],
  ['salt', 'Salt', 'Sal', 'neutral', 'listed', '', 'noCarb', 'salt|sea salt|iodized salt|iodised salt|sodium chloride|sal|sal marinho|sal iodado|sal refinado|cloreto de sodio|sel|sel marin|sel iode|chlorure de sodium'],
  ['vinegar', 'Vinegar (white, wine, rice or cider)', 'Vinagre (branco, de vinho, de arroz ou de maçã)', 'eat', 'listed', '', 'guide',
    'vinegar|white vinegar|distilled vinegar|spirit vinegar|cider vinegar|apple cider vinegar|wine vinegar|red wine vinegar|white wine vinegar|rice vinegar|vinagre|vinagre de alcool|vinagre de maca|vinagre de vinho|vinagre de arroz|vinagre branco|vinaigre|vinaigre blanc|vinaigre d alcool|vinaigre de cidre|vinaigre de vin|vinaigre de riz', { food: 'vinegar' }],
  ['balsamic', 'Balsamic vinegar', 'Vinagre balsâmico', 'limit', 'unverified', 'fructose', 'dose', 'balsamic vinegar|balsamic|vinagre balsamico|aceto balsamico|vinaigre balsamique'],
  ['acids', 'Food acids and acidity regulators', 'Acidulantes e reguladores de acidez', 'neutral', 'group', '', 'noCarb',
    'trisodium phosphate|disodium phosphate|dipotassium phosphate|monopotassium phosphate|sodium phosphate|potassium phosphate|tetrasodium pyrophosphate|sodium hexametaphosphate|sodium tripolyphosphate|fosfato de sodio|fosfato dissodico|fosfato tricalcico|fosfato de potassio|fosfato monossodico|fosfato monocalcico|fosfato monopotassico|fosfato dipotassico|fosfato trissodico|difosfato dissodico|difosfato tetrassodico|difosfato tetrapotassico|trifosfato pentassodico|trifosfato pentapotassico|pirofosfato de sodio|pirofosfato acido de sodio|pirofosfato tetrassodico|polifosfato de sodio|tripolifosfato de sodio|hexametafosfato de sodio|pyrophosphate de sodium|polyphosphate de sodium|phosphate de sodium|phosphate disodique|phosphate dipotassique|citric acid|ascorbic acid|lactic acid|acetic acid|malic acid|fumaric acid|tartaric acid|phosphoric acid|sodium citrate|potassium citrate|calcium citrate|sodium lactate|calcium lactate|sodium acetate|sodium diacetate|acidity regulator|acidulant|acido citrico|acido ascorbico|acido latico|acido lactico|acido acetico|acido malico|acido fumarico|acido tartarico|acido fosforico|citrato de sodio|citrato de potassio|lactato de sodio|acetato de sodio|regulador de acidez|acidulante|acide citrique|acide ascorbique|acide lactique|acide acetique|acide malique|acide fumarique|acide tartrique|acide phosphorique|citrate de sodium|citrate de potassium|lactate de sodium|acetate de sodium|correcteur d acidite|acidifiant',
    { codes: ['260', '262', '270', '296', '297', '300', '301', '325', '326', '327', '330', '331', '332', '333', '334', '338', '339', '340', '341', '450', '451', '452'] }],
  ['raising', 'Raising agents and yeast', 'Fermentos e agentes de crescimento', 'neutral', 'group', '', 'noCarb',
    'baking soda|sodium bicarbonate|bicarbonate of soda|baking powder|leavening|raising agent|sodium acid pyrophosphate|monocalcium phosphate|sodium aluminum phosphate|ammonium bicarbonate|cream of tartar|yeast|baker yeast|bicarbonato de sodio|fermento quimico|fermento em po|fermento biologico|levedura|agente de crescimento|pirofosfato acido de sodio|bicarbonato de amonio|bicarbonate de sodium|poudre a lever|levure|levure chimique|agent levant|poudre levante|diphosphate disodique',
    { codes: ['500', '501', '503', '336'] }],
  ['yeast-extract', 'Yeast extract', 'Extrato de levedura', 'eat', 'group', '', 'noCarb', 'yeast extract|autolyzed yeast|autolysed yeast extract|extrato de levedura|levedura autolisada|extrait de levure'],
  ['thickeners', 'Gums and gelling agents (xanthan, gellan, carrageenan, agar, cellulose, gelatin)', 'Gomas e gelificantes (xantana, gelana, carragena, ágar, celulose, gelatina)', 'neutral', 'group', '', 'noCarb',
    'xanthan|xanthan gum|gellan|gellan gum|carrageenan|carrageenan gum|agar|agar agar|cellulose|microcrystalline cellulose|cellulose gum|carboxymethylcellulose|methylcellulose|hydroxypropyl methylcellulose|gelatin|gelatine|gelling agent|thickener|stabilizer|stabiliser|goma xantana|goma gelana|carragena|carragenina|agar|celulose|celulose microcristalina|carboximetilcelulose|metilcelulose|gelatina|espessante|estabilizante|geleificante|gomme xanthane|gomme gellane|carraghenane|carraghenanes|gelose|cellulose microcristalline|carboxymethylcellulose|gelatine|epaississant|stabilisant|gelifiant',
    { codes: ['406', '407', '407a', '415', '418', '460', '461', '463', '464', '465', '466', '441'] }],
  ['gums-fibre', 'Guar, locust bean, acacia gum or pectin', 'Goma guar, jataí, arábica ou pectina', 'limit', 'unverified', '', 'fibre',
    'guar|guar gum|locust bean gum|carob bean gum|carob gum|gum arabic|acacia gum|acacia|pectin|tara gum|konjac|glucomannan|goma guar|goma jatai|goma alfarroba|goma arabica|goma acacia|pectina|goma tara|gomme de guar|farine de graines de caroube|gomme de caroube|gomme arabique|gomme d acacia|pectine|gomme tara',
    { codes: ['410', '412', '414', '417', '425', '440'] }],
  ['emulsifiers', 'Emulsifiers (mono- and diglycerides etc.)', 'Emulsificantes (mono e diglicerídeos etc.)', 'neutral', 'group', '', 'noCarb',
    'emulsifier|mono and diglyceride|monoglyceride|diglyceride|mono and diglycerides of fatty acid|polysorbate|sodium stearoyl lactylate|datem|polyglycerol polyricinoleate|pgpr|emulsificante|emulsionante|mono e diglicerideo|monoglicerideo|estearoil lactilato de sodio|polirricinoleato de poliglicerol|emulsifiant|mono et diglyceride|mono et diglycerides d acides gras|stearoyl lactylate de sodium',
    { codes: ['471', '472e', '476', '481', '433', '435', '491', '492'] }],
  ['colours', 'Colours', 'Corantes', 'neutral', 'group', '', 'noCarb',
    'color|colour|coloring|colouring|caramel color|caramel colour|annatto|beta carotene|paprika extract|curcumin|turmeric extract|beetroot red|anthocyanin|carmine|titanium dioxide|spirulina extract|red 40|yellow 5|yellow 6|blue 1|corante|corante caramelo|corante natural|urucum|betacaroteno|curcumina|carmim|antocianina|dioxido de titanio|colorant|colorant caramel|rocou|bixine|beta carotene|curcumine|rouge de betterave|carmin|anthocyane|tartrazine|tartrazina|sunset yellow|sunset yellow fcf|jaune soleil couchant|amarelo crepusculo|allura red|allura red ac|rouge allura|rouge allura ac|vermelho allura|erythrosine|eritrosina|brilliant blue|brilliant blue fcf|bleu brillant|bleu brillant fcf|azul brilhante|indigo carmine|indigotine|indigotina|ponceau|ponceau 4r|carmoisine|azorubine|azorrubina|fast green|red 3|blue 2|green 3|vermelho 40|amarelo 5|amarelo 6',
    { codes: ['100', '101', '102', '110', '120', '122', '124', '127', '129', '132', '133', '143', '140', '141', '150a', '150b', '150c', '150d', '160a', '160b', '160c', '162', '163', '171'] }],
  ['preservatives', 'Preservatives and antioxidants', 'Conservantes e antioxidantes', 'neutral', 'group', '', 'noCarb',
    'preservative|antioxidant|erythorbic acid|sodium erythorbate|acido eritorbico|eritorbato de sodio|acide erythorbique|potassium sorbate|sorbic acid|calcium sorbate|sodium benzoate|potassium benzoate|benzoic acid|calcium propionate|sodium propionate|sodium nitrite|sodium nitrate|potassium nitrate|sodium metabisulfite|sodium metabisulphite|potassium metabisulfite|sulphur dioxide|sulfur dioxide|sulfite|sulphite|nisin|natamycin|tocopherol|mixed tocopherols|ascorbyl palmitate|palmitato de ascorbila|palmitate d ascorbyle|vitamin e|rosemary extract|bht|bha|tbhq|edta|calcium disodium edta|sodium erythorbate|sodium ascorbate|conservante|conservador|antioxidante|sorbato de potassio|acido sorbico|benzoato de sodio|propionato de calcio|nitrito de sodio|nitrato de sodio|metabissulfito de sodio|dioxido de enxofre|tocoferol|extrato de alecrim|eritorbato de sodio|ascorbato de sodio|conservateur|antioxydant|sorbate de potassium|acide sorbique|benzoate de sodium|propionate de calcium|nitrite de sodium|nitrate de sodium|metabisulfite de sodium|anhydride sulfureux|tocopherols|extrait de romarin|erythorbate de sodium|ascorbate de sodium',
    { codes: ['200', '202', '203', '210', '211', '212', '220', '221', '223', '224', '228', '234', '235', '249', '250', '251', '252', '280', '281', '282', '306', '307', '308', '304', '309', '310', '316', '319', '320', '321', '385', '386', '392'] }],
  ['enhancers', 'Flavour enhancers (MSG, nucleotides)', 'Realçadores de sabor (glutamato, nucleotídeos)', 'neutral', 'group', '', 'noCarb',
    'monosodium glutamate|msg|disodium inosinate|disodium guanylate|disodium ribonucleotide|flavour enhancer|flavor enhancer|glutamato monossodico|inosinato dissodico|guanilato dissodico|realcador de sabor|glutamate monosodique|inosinate disodique|guanylate disodique|exhausteur de gout',
    { codes: ['620', '621', '627', '631', '635'] }],
  ['minerals', 'Vitamins and minerals', 'Vitaminas e minerais', 'neutral', 'group', '', 'noCarb',
    'vitamin|vitamins|niacin|niacinamide|thiamine|thiamin|thiamine mononitrate|riboflavin|folic acid|folate|pyridoxine|cyanocobalamin|biotin|pantothenate|calcium pantothenate|cholecalciferol|retinyl palmitate|iron|reduced iron|ferrous sulfate|ferrous fumarate|zinc|zinc oxide|calcium|calcium carbonate|calcium phosphate|tricalcium phosphate|ferric phosphate|ferric orthophosphate|ferric pyrophosphate|electrolytic iron|fosfato ferrico|pirofosfato ferrico|phosphate ferrique|pyrophosphate ferrique|magnesium|potassium chloride|calcium chloride|potassium iodide|sodium selenite|vitamina|niacina|tiamina|riboflavina|acido folico|piridoxina|cianocobalamina|biotina|ferro|ferro reduzido|sulfato ferroso|fumarato ferroso|zinco|oxido de zinco|calcio|carbonato de calcio|fosfato de calcio|fosfato tricalcico|magnesio|cloreto de potassio|cloreto de calcio|iodeto de potassio|vitamine|niacine|thiamine|riboflavine|acide folique|pyridoxine|fer|fer reduit|sulfate ferreux|oxyde de zinc|carbonate de calcium|phosphate de calcium|phosphate tricalcique|chlorure de potassium|chlorure de calcium',
    { codes: ['170', '341', '509', '508', '516'] }],
  ['anticaking', 'Anti-caking agents', 'Antiumectantes', 'neutral', 'group', '', 'noCarb', 'anti caking agent|anticaking agent|silicon dioxide|silica|calcium silicate|magnesium carbonate|antiumectante|dioxido de silicio|silicato de calcio|antiagglomerant|dioxyde de silicium|silicate de calcium', { codes: ['504', '551', '552', '553', '554', '556', '559', '535', '536'] }],
  ['glazing', 'Glazing agents and wax', 'Agentes de brilho e ceras', 'neutral', 'group', '', 'noCarb', 'glazing agent|carnauba wax|beeswax|shellac|agente de brilho|cera de carnauba|cera de abelha|goma laca|agent d enrobage|cire de carnauba|cire d abeille|shellac', { codes: ['901', '903', '904'] }],

  // ---- Composite / undeclared ----
  ['flavouring', 'Flavouring / natural flavour (composition not declared)', 'Aromatizante / aroma natural (composição não declarada)', 'uncertain', 'unverified', '', 'composite',
    'flavour|flavor|flavouring|flavoring|natural flavour|natural flavor|natural flavouring|natural flavoring|artificial flavour|artificial flavor|natural and artificial flavor|smoke flavour|smoke flavoring|aroma|aroma natural|aroma artificial|aroma identico ao natural|aromatizante|aromatizantes|aroma de fumaca|arome|arome naturel|aromes|aromes naturels|arome artificiel|arome de fumee'],
  ['spices', 'Spices / seasoning (composition not declared)', 'Especiarias / tempero (composição não declarada)', 'uncertain', 'unverified', 'fructans', 'composite',
    'spice|spices|spice extract|seasoning|seasoning mix|condiment|especiaria|especiarias|condimento|tempero|tempero pronto|epice|epices|assaisonnement|melange d epices'],
  ['stock', 'Stock / broth / bouillon (composition not declared)', 'Caldo (composição não declarada)', 'uncertain', 'unverified', 'fructans', 'composite',
    'stock|broth|bouillon|vegetable stock|chicken stock|beef stock|vegetable broth|chicken broth|beef broth|vegetable powder|dehydrated vegetable|caldo|caldo de legumes|caldo de galinha|caldo de carne|legumes desidratados|fond|fond de volaille|bouillon de legumes|legumes deshydrates'],
  ['herbs', 'Herbs (mixed, not named)', 'Ervas (mistas, não nomeadas)', 'limit', 'group', '', 'dose', 'herb|herbs|mixed herbs|dried herbs|erva|ervas|ervas finas|ervas desidratadas|herbe|herbes|fines herbes|herbes de provence', { sources: ['FLAV15'] }],
  ['fibre', 'Added fibre (source not stated)', 'Fibra adicionada (fonte não informada)', 'uncertain', 'unverified', 'fructans,gos', 'composite',
    'fiber|fibre|dietary fiber|dietary fibre|soluble fiber|soluble corn fiber|soluble corn fibre|resistant dextrin|resistant maltodextrin|prebiotic fiber|fibra|fibra alimentar|fibra soluvel|dextrina resistente|fibre alimentaire|fibre soluble|dextrine resistante'],
  ['protein-generic', 'Protein (source not stated)', 'Proteína (fonte não informada)', 'uncertain', 'unverified', '', 'composite', 'protein|vegetable protein|plant protein|protein blend|proteina|proteina vegetal|proteine|proteine vegetale'],

  // ---- Drinks and triggers ----
  ['caffeine', 'Caffeine', 'Cafeína', 'neutral', 'group', '', 'noCarb', 'caffeine|cafeina|cafeine', { trigger: 'caffeine' }],
  ['coffee', 'Coffee', 'Café', 'eat', 'listed', '', 'guide', 'coffee|coffee bean|coffee extract|instant coffee|soluble coffee|cafe|cafe soluvel|cafe torrado|extrato de cafe|extrait de cafe|cafe soluble', { food: 'black-coffee', trigger: 'caffeine' }],
  ['tea', 'Black or green tea', 'Chá preto ou verde', 'eat', 'listed', '', 'guide', 'tea|black tea|green tea|tea extract|green tea extract|cha|cha preto|cha verde|extrato de cha|the noir|the vert|extrait de the', { food: 'green-tea', trigger: 'caffeine' }],
  ['guarana', 'Guaraná', 'Guaraná', 'neutral', 'unverified', '', 'noCarb', 'guarana|guarana extract|extrato de guarana|extrait de guarana', { trigger: 'caffeine' }],
  ['carbonation', 'Carbonated water / carbon dioxide', 'Água gaseificada / gás carbônico', 'neutral', 'listed', '', 'noCarb',
    'carbonated water|carbon dioxide|sparkling water|soda water|agua gaseificada|agua carbonatada|gas carbonico|dioxido de carbono|eau gazeuse|eau gazeifiee|gaz carbonique|anhydride carbonique|dioxyde de carbone', { codes: ['290'], trigger: 'carbonation' }],
  ['alcohol', 'Alcohol (ethanol)', 'Álcool (etanol)', 'uncertain', 'listed', '', 'drinkType', 'alcohol|ethanol|ethyl alcohol|alcool|alcool etilico|alcool ethylique', { trigger: 'alcohol', sources: ['ALC18'] }],
  ['hops', 'Hops', 'Lúpulo', 'neutral', 'group', '', 'noCarb', 'hop|hops|hop extract|lupulo|extrato de lupulo|houblon|extrait de houblon'],
  ['chilli', 'Chilli / capsaicin', 'Pimenta / capsaicina', 'eat', 'listed', '', 'guide',
    'chili|chilli|chile|chili pepper|chile pepper|anaheim|anaheim pepper|poblano|serrano|serrano pepper|ancho|guajillo|chilli pepper|red pepper flake|crushed red pepper|cayenne|cayenne pepper|capsaicin|capsicum extract|jalapeno|habanero|chipotle|pimenta|pimenta vermelha|pimenta calabresa|pimenta malagueta|pimenta caiena|capsaicina|piment|piment rouge|piment de cayenne|capsaicine', { trigger: 'spicy', sources: ['FLAV15'] }],
  ['pepper', 'Black / white pepper', 'Pimenta-do-reino', 'eat', 'listed', '', 'guide', 'black pepper|white pepper|ground pepper|pepper|pimenta do reino|pimenta preta|pimenta branca|poivre|poivre noir|poivre blanc', { sources: ['MLIST'] }],

  // ---- Common whole foods with label spellings not in the guide ----
  ['cocoa', 'Cocoa / cocoa mass', 'Cacau / massa de cacau', 'limit', 'listed', 'fructans', 'guide', 'cocoa|cocoa powder|cocoa bean|cacao|cocoa mass|cocoa liquor|chocolate liquor|licor de cacau|licor de cacao|cacau|cacau em po|massa de cacau|liquor de cacau|cacao en poudre|pate de cacao|cacao maigre', { food: 'cocoa-powder' }],
  ['cocoa-butter', 'Cocoa butter', 'Manteiga de cacau', 'neutral', 'listed', '', 'noCarb', 'cocoa butter|manteiga de cacau|beurre de cacao'],
  ['dark-chocolate', 'Dark chocolate', 'Chocolate amargo', 'limit', 'listed', 'fructans', 'guide', 'chocolate|dark chocolate|semisweet chocolate|bittersweet chocolate|chocolate chip|chocolate amargo|chocolate meio amargo|chocolate em po|chocolat|chocolat noir|pepite de chocolat', { food: 'dark-chocolate-small' }],
  ['coconut', 'Coconut', 'Coco', 'limit', 'listed', 'sorbitol', 'guide', 'coconut|desiccated coconut|coconut milk|coconut cream|coconut flour|coco|coco ralado|leite de coco|creme de coco|farinha de coco|noix de coco|lait de coco|creme de coco|farine de coco', { food: 'coconut' }],
  ['almond-drink', 'Almond beverage', 'Bebida de amêndoa', 'eat', 'listed', '', 'guide', 'almond milk|almond drink|almond beverage|bebida de amendoa|bebida vegetal de amendoa|boisson a l amande|lait d amande', { food: 'almond-milk' }],
  ['rice-drink', 'Rice beverage', 'Bebida de arroz', 'eat', 'listed', '', 'guide', 'rice milk|rice drink|rice beverage|bebida de arroz|boisson au riz|lait de riz', { food: 'rice-milk' }],
  ['peanut', 'Peanuts', 'Amendoim', 'limit', 'serve', '', 'guide', 'peanut|roasted peanut|peanut paste|peanut butter|amendoim|pasta de amendoim|arachide|cacahuete|beurre d arachide|beurre de cacahuete', { food: 'peanuts' }],
  ['almond', 'Almonds', 'Amêndoas', 'limit', 'serve', 'gos', 'guide', 'almond|almond flour|ground almond|almond meal|almond butter|amendoa|farinha de amendoa|pasta de amendoa|amande|poudre d amande|farine d amande|puree d amande', { food: 'almonds-small' }],
  ['hazelnut', 'Hazelnuts', 'Avelãs', 'limit', 'serve', 'gos', 'guide', 'hazelnut|hazelnut paste|avela|pasta de avela|noisette|pate de noisette', { food: 'hazelnuts' }],
  ['walnut', 'Walnuts', 'Nozes', 'eat', 'serve', '', 'guide', 'walnut|noz|nozes|noix', { food: 'walnuts' }],
  ['cashew', 'Cashews', 'Castanha-de-caju', 'avoid', 'listed', 'gos,fructans', 'gos', 'cashew|cashew nut|castanha de caju|caju|noix de cajou|cajou', { food: 'cashews-regular' }],
  ['pistachio', 'Pistachios', 'Pistache', 'avoid', 'listed', 'gos,fructans', 'gos', 'pistachio|pistache|pistache', { food: 'pistachios' }],
  ['egg', 'Egg', 'Ovo', 'eat', 'listed', '', 'plainProtein', 'egg|whole egg|egg white|egg yolk|egg powder|dried egg|pasteurized egg|ovo|ovo integral|clara de ovo|gema de ovo|ovo em po|oeuf|oeuf entier|blanc d oeuf|jaune d oeuf|oeuf en poudre', { food: 'eggs' }],
  ['meat-fish', 'Plain meat, poultry or fish', 'Carne, frango ou peixe simples', 'eat', 'group', '', 'plainProtein',
    'chicken|chicken breast|beef|pork|turkey|lamb|fish|tuna|salmon|sardine|mackerel|shrimp|ham|frango|peito de frango|carne bovina|carne suina|carne de porco|peru|cordeiro|peixe|atum|salmao|sardinha|cavalinha|camarao|poulet|blanc de poulet|boeuf|porc|dinde|agneau|poisson|thon|saumon|sardine|maquereau|crevette', { sources: ['SL25'] }],
  ['tomato', 'Tomato', 'Tomate', 'eat', 'listed', '', 'guide', 'tomato|tomatoes|crushed tomato|diced tomato|tomate|tomate pelado|tomate picado|tomate concasse', { food: 'tomatoes' }],
  ['tomato-paste', 'Tomato paste / concentrate', 'Extrato / concentrado de tomate', 'limit', 'listed', 'fructose,fructans', 'guide', 'tomato paste|tomato puree|tomato concentrate|concentrated tomato|extrato de tomate|polpa de tomate|concentrado de tomate|pure de tomate|concentre de tomate|puree de tomate|double concentre de tomate', { food: 'tomato-paste' }],
  ['carrot', 'Carrot', 'Cenoura', 'eat', 'serve', '', 'guide', 'carrot|cenoura|carotte', { food: 'carrots' }],
  ['celery', 'Celery', 'Aipo / salsão', 'limit', 'listed', 'mannitol', 'guide', 'celery|celery powder|celery seed|aipo|salsao|celeri|celeri en poudre', { food: 'celery-stalks' }],
  ['mushroom', 'Mushrooms', 'Cogumelos', 'avoid', 'listed', 'mannitol', 'guide', 'mushroom|mushroom extract|cogumelo|champignon|champignon de paris|extrait de champignon', { food: 'mushrooms' }],
  ['lemon', 'Lemon / lime juice', 'Suco de limão', 'eat', 'listed', '', 'guide', 'lemon|lemon juice|lime|lime juice|lemon juice concentrate|limao|suco de limao|lima|citron|jus de citron|citron vert|jus de citron vert', { food: 'lemon', sources: ['FLAV15'] }],
  ['orange', 'Orange', 'Laranja', 'eat', 'serve', '', 'guide', 'orange|orange juice|laranja|suco de laranja|jus d orange', { food: 'oranges' }],
  ['strawberry', 'Strawberries', 'Morangos', 'eat', 'listed', '', 'guide', 'strawberry|morango|fraise', { food: 'strawberries' }],
  ['banana', 'Banana (ripeness not stated)', 'Banana (maturação não informada)', 'limit', 'listed', 'fructans', 'dose', 'banana|banana puree|banane|puree de banane', { sources: ['FIB21'] }],
  ['soy-sauce', 'Soy sauce', 'Molho de soja', 'limit', 'listed', 'fructans', 'guide', 'soy sauce|soya sauce|tamari|shoyu|molho de soja|molho shoyu|sauce soja|sauce de soja', { food: 'soy-sauce' }],
  ['green-bean', 'Green beans', 'Vagem', 'limit', 'serve', 'sorbitol', 'guide', 'green bean|string bean|vagem|haricot vert', { food: 'green-beans' }],
  ['bean-sprout', 'Bean sprouts', 'Broto de feijão', 'eat', 'listed', '', 'guide', 'bean sprout|mung bean sprout|broto de feijao|moyashi|germe de soja|pousse de haricot mungo', { food: 'bean-sprouts' }],
  ['vanillin', 'Vanillin', 'Vanilina', 'neutral', 'group', '', 'noCarb', 'vanillin|ethyl vanillin|vanilina|etilvanilina|vanilline|ethylvanilline'],
  ['vanilla', 'Vanilla / vanilla extract', 'Baunilha / extrato de baunilha', 'limit', 'unverified', '', 'dose', 'vanilla|vanilla bean|vanilla extract|natural vanilla flavor|vanilla powder|baunilha|fava de baunilha|extrato de baunilha|vanille|gousse de vanille|extrait de vanille'],
  ['tofu', 'Tofu (firm)', 'Tofu (firme)', 'eat', 'serve', '', 'plainProtein', 'tofu|firm tofu|tofu firme|tofu ferme', { sources: ['FIB21'] }],
];

function splitGroups(s: string): FodmapGroup[] {
  return s ? (s.split(',') as FodmapGroup[]) : [];
}

export const LEXICON: LexEntry[] = ROWS.map(([id, en, pt, status, evidence, groups, note, terms, extra]) => ({
  id,
  en,
  pt,
  status,
  evidence,
  groups: splitGroups(groups),
  note,
  terms: [...new Set(terms.split('|'))],
  ...extra,
}));

export const LEXICON_BY_ID = new Map(LEXICON.map((e) => [e.id, e]));

/** E/INS number (digits plus optional letter) → lexicon entry. */
export const CODE_INDEX = new Map<string, LexEntry>();
for (const e of LEXICON) for (const c of e.codes ?? []) CODE_INDEX.set(c, e);

/** Words that mark a precautionary or allergen statement (not ingredients). */
export const PRECAUTION_MARKERS = [
  'may contain', 'may also contain', 'made in a facility', 'produced in a facility', 'processed in a facility', 'traces of', 'contains traces',
  'pode conter', 'contem tracos', 'pode conter tracos', 'fabricado em', 'alergicos', 'alergenicos',
  'peut contenir', 'traces de', 'traces eventuelles', 'fabrique dans',
];

/** Parenthesised words that only declare the source of a refined ingredient, e.g. "glucose syrup (wheat)". */
export const SOURCE_WORDS = new Set([
  'wheat', 'barley', 'soy', 'soya', 'milk', 'corn', 'maize', 'potato', 'tapioca', 'sunflower', 'rapeseed', 'rice', 'pea',
  'canola', 'soybean', 'soya bean', 'cottonseed', 'palm', 'palm kernel', 'olive', 'safflower', 'coconut', 'peanut', 'sesame', 'algodao', 'palma', 'oliva', 'canola', 'coton', 'palme', 'olive', 'arachide',
  'trigo', 'cevada', 'soja', 'leite', 'milho', 'batata', 'mandioca', 'girassol', 'arroz', 'ervilha',
  'ble', 'orge', 'lait', 'mais', 'pomme de terre', 'tournesol', 'colza', 'riz', 'pois',
]);
