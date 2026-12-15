/**
 * What each ingredient does in each recipe — the culinary role, used by "What Can I Cook?" to decide what may
 * be left out of a simplified (adapted) version, what counts as a main ingredient for relevance and ranking,
 * and which substitutions make sense in context. Clinical assessment never uses this file: adapted recipes are
 * re-evaluated by the Food Guide engine (src/lib/analysis.ts) like any other recipe.
 *
 * Roles that may be left out of an adapted recipe (always disclosed): side, garnish, herb.
 * Everything else is essential. A recipe's own `optional` flag is separate and unchanged.
 *
 * Defaults come from the ingredient; RECIPE_ROLES overrides them recipe by recipe after reviewing all 81 recipes.
 */
export type IngredientRole =
  | 'main' // the protein or defining food (chicken, beef, fish, eggs, tofu)
  | 'base' // the starch the dish is built on (rice, potatoes, quinoa, tortillas, oats)
  | 'component' // other essential food (vegetables in a stew, milk in a pudding)
  | 'side' // an accompaniment cooked or served separately (carrots and spinach beside the chicken)
  | 'flavour' // spices, citrus, sauces, sweeteners, leaveners: essential, never silently dropped
  | 'herb' // aromatic herbs (rosemary, thyme, bay leaf, oregano): may be left out, flavour changes
  | 'garnish' // finishing herbs, seeds and toppings: may be left out
  | 'seasoning' // salt and black pepper
  | 'fat' // cooking fat
  | 'liquid'; // cooking water

export const OMITTABLE_ROLES: ReadonlySet<IngredientRole> = new Set(['side', 'garnish', 'herb']);
/** Roles that make a recipe relevant to the kitchen. */
export const KEY_ROLES: ReadonlySet<IngredientRole> = new Set(['main', 'base', 'component']);

const DEFAULTS: Record<string, IngredientRole> = {};
const set = (role: IngredientRole, ids: string[]) => ids.forEach((id) => (DEFAULTS[id] = role));
set('seasoning', ['salt', 'black-pepper']);
set('liquid', ['still-water']);
set('fat', ['olive-oil', 'evoo', 'canola-oil', 'sunflower-oil', 'avocado-oil', 'peanut-oil', 'coconut-oil']);
set('herb', ['rosemary', 'thyme', 'bay-leaf', 'oregano', 'dill', 'basil']);
set('garnish', ['parsley', 'cilantro', 'green-onion-tops', 'mint', 'sesame-seeds', 'pumpkin-seeds']);
set('flavour', [
  'paprika', 'cumin', 'turmeric', 'cinnamon', 'cloves', 'curry-powder', 'ginger', 'lemon', 'lime', 'soy-sauce', 'vinegar', 'vinegar-plain',
  'sugar', 'maple-syrup', 'vanilla-extract', 'baking-powder', 'cornstarch', 'tomato-paste', 'ketchup', 'mustard', 'mayonnaise-plain', 'nori',
]);
set('main', [
  'chicken-breast', 'chicken-thighs', 'chicken-legs', 'chicken-drumsticks', 'chicken-whole', 'beef-lean', 'ground-beef', 'fish-plain', 'salmon',
  'shrimp', 'pork-plain', 'firm-tofu', 'linguica', 'bacon', 'eggs',
]);
set('base', [
  'rice-white', 'rice-basmati', 'quinoa', 'potatoes-white', 'sweet-potatoes', 'polenta', 'tapioca-starch', 'oats-rolled', 'rice-noodles',
  'gluten-free-pasta', 'corn-tortilla-wraps', 'sourdough', 'flocao-milho', 'rice-flour', 'plain-rice-cakes', 'air-fried-fries', 'popcorn',
  'gluten-free-bread',
]);

/** Recipe-specific roles, where the default does not describe what the ingredient does in that dish. */
export const RECIPE_ROLES: Record<string, Record<string, IngredientRole>> = {
  // Breakfast
  'ovos-mexidos-espinafre-tomate': { butter: 'fat' },
  'panquecas-aveia-banana': { butter: 'fat', eggs: 'component', strawberries: 'garnish' },
  'batata-rosti-ovo': { butter: 'fat' },
  'ovos-bacon-queijo': { butter: 'fat', tomatoes: 'side' },
  'pao-de-queijo-caseiro': { eggs: 'component' },
  // Lunch
  'prato-feito-frango-grelhado': { carrots: 'side', spinach: 'side' },
  'strogonoff-frango-sem-lactose': { 'rice-white': 'side' },
  'moqueca-de-peixe-leve': { 'rice-white': 'side' },
  'salpicao-de-frango': { 'potato-chips-plain': 'garnish' },
  'frango-xadrez': { 'rice-white': 'side', peanuts: 'garnish' },
  'tilapia-grelhada-vinagrete': { tomatoes: 'side', cucumber: 'side', 'vinegar-plain': 'side', lettuce: 'side' },
  'salmao-batata-verdes': { 'potatoes-white': 'side', 'green-beans': 'side' },
  'wrap-frango-tortilha-milho': { cucumber: 'side' },
  'bowl-carne-moida-arroz': { cucumber: 'side', eggs: 'side' },
  'macarrao-arroz-camarao': { peanuts: 'garnish' },
  'frango-curry-basmati': { 'rice-basmati': 'side' },
  'peixe-grelhado-batata-salada': { 'potatoes-white': 'side', lettuce: 'side', cucumber: 'side' },
  'bife-grelhado-arroz-salada': { tomatoes: 'side', cucumber: 'side', vinegar: 'side' },
  // Dinner
  'espetinho-de-frango': { 'farinha-de-mandioca': 'side', butter: 'side', tomatoes: 'side', 'vinegar-plain': 'side' },
  'espetinho-de-carne': { 'potatoes-white': 'side', 'mayonnaise-plain': 'side' },
  'camarao-molho-tomate': { 'rice-white': 'side' },
  'bisteca-porco-legumes': { 'potatoes-white': 'side', carrots: 'side', zucchini: 'side' },
  'costelinha-assada-batatas': { 'potatoes-white': 'side' },
  'frango-assado-limao-alecrim': { 'potatoes-white': 'side' },
  'hamburguer-caseiro-batata': { 'potatoes-white': 'side', lettuce: 'side', tomatoes: 'side' },
  'tofu-salteado-legumes': { 'rice-white': 'side' },
  'tacos-carne-tortilha-milho': { lettuce: 'garnish', lime: 'garnish' },
  'salmao-quinoa-legumes': { carrots: 'side', eggplant: 'side', spinach: 'side' },
  'arroz-frito-ovo': { 'green-onion-tops': 'component' },
  'macarrao-sem-gluten-almondegas': { eggs: 'component', 'oats-rolled': 'component' },
  // Snacks and desserts: eggs bind or set the dish rather than being the main food.
  'bolo-de-fuba': { eggs: 'component', butter: 'fat' },
  'pudim-de-leite-sem-lactose': { eggs: 'component' },
  'arroz-doce-sem-lactose': { lemon: 'garnish' },
  'cocada-de-forno': { eggs: 'component' },
  'cookies-pasta-amendoim': { eggs: 'component' },
  'muffin-mirtilo-sem-gluten': { eggs: 'component', lemon: 'garnish' },
  'bolo-de-banana-low-fodmap': { eggs: 'component' },
  quindim: { eggs: 'component' },
};

export function roleOf(recipeId: string, ingredientId: string): IngredientRole {
  return RECIPE_ROLES[recipeId]?.[ingredientId] ?? DEFAULTS[ingredientId] ?? 'component';
}

/**
 * Recipes that need a particular kind of rice: long-grain varieties (basmati, jasmine, parboiled) do not make
 * sushi, risotto or rice pudding. In these recipes only the listed ids satisfy the rice requirement.
 */
export const RECIPE_ACCEPTS: Record<string, Record<string, string[]>> = {
  'sushi-caseiro-salmao': { 'rice-white': ['rice-white', 'sushi-rice'] },
  'risoto-abobrinha': { 'rice-white': ['rice-white', 'arborio-rice'] },
  'arroz-doce-sem-lactose': { 'rice-white': ['rice-white', 'arborio-rice', 'sushi-rice'] },
};
