import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as cheerio from 'cheerio';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDir, '../..');
const inputDir = path.join(projectRoot, 'server', 'data', 'raw');
const outputDir = path.join(projectRoot, 'server', 'data');
const itemUrl = 'https://pindrop.gg/medieval-dynasty/items';
const craftingUrl = 'https://pindrop.gg/medieval-dynasty/crafting';

function fail(message) {
  throw new Error(message);
}

function readText(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    fail(`无法读取 ${path.relative(projectRoot, filePath)}: ${error.message}`);
  }
}

function normalizeText(value) {
  return value.replace(/\s+/g, ' ').trim();
}

function readNameLists(text) {
  const lists = { Buildings: [], Facilities: [], Aliases: [] };
  let section = null;

  for (const [index, rawLine] of text.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      const heading = line.match(/^#\s*(Buildings|Facilities|Aliases)\s*$/i);
      if (heading) section = heading[1][0].toUpperCase() + heading[1].slice(1).toLowerCase();
      continue;
    }
    if (!section) fail(`buildings.txt 第 ${index + 1} 行在段落标题之前出现条目: ${line}`);

    if (section === 'Aliases') {
      const alias = line.match(/^(.+?)\s*->\s*(.+)$/);
      if (!alias) fail(`buildings.txt 第 ${index + 1} 行别名格式异常: ${line}`);
      lists.Aliases.push({ alias: alias[1].trim(), canonical: alias[2].trim() });
    } else {
      lists[section].push(line);
    }
  }

  if (!lists.Buildings.length || !lists.Facilities.length) {
    fail('buildings.txt 缺少 Buildings 或 Facilities 条目。');
  }
  for (const { alias, canonical } of lists.Aliases) {
    if (!lists.Buildings.includes(canonical)) {
      fail(`别名目标不在 Buildings 白名单中: ${alias} -> ${canonical}`);
    }
  }
  return lists;
}

function parseHtmlRecords(html, pageName) {
  const $ = cheerio.load(html);
  const records = [];
  $('li.mdc-k').each((_, element) => {
    const row = $(element);
    const name = normalizeText(row.find('p.mdc-n').first().text());
    if (!name) fail(`${pageName} 中发现没有名称的 li.mdc-k（id=${row.attr('id') || '无'}）。`);
    records.push({ id: row.attr('id') || '', name, row, $ });
  });
  return records;
}

function parseAmount(text, label, itemName) {
  const match = text.match(new RegExp(`\\b${label}\\s*:?\\s*([\\d,]+(?:\\.\\d+)?)`, 'i'));
  if (!match) fail(`${itemName} 的 ${label} 数值无法解析: ${text}`);
  const value = Number(match[1].replace(/,/g, ''));
  if (!Number.isFinite(value)) fail(`${itemName} 的 ${label} 不是有效数值: ${match[1]}`);
  return value;
}

function parseItems(records, sourceName) {
  const items = [];
  const byId = new Map();
  const byName = new Map();
  const byDomId = new Map();

  for (const record of records) {
    const { row, $, name, id } = record;
    const description = normalizeText(row.find('p.mdc-d').first().text());
    let weight = null;
    let basePrice = null;

    row.find('p.mdc-l').each((_, element) => {
      const text = normalizeText($(element).text());
      if (/^Weight\s*:/i.test(text)) {
        weight = parseAmount(text, 'Weight', name);
        basePrice = parseAmount(text, 'price', name);
      }
    });
    if (basePrice === null) fail(`${name} 缺少或无法解析 price 行。`);
    if (!id) fail(`${name} 缺少 li 的 id 属性。`);

    const item = {
      item_id: id,
      item_name: name,
      base_price: basePrice,
      source: {
        name: sourceName,
        url: itemUrl,
      },
      weight,
      recipes: [],
      buildings: [],
      review: { status: 'pending', flags: [], note: '' },
      description,
      madeBy: [],
    };

    row.find('p.mdc-l').each((_, element) => {
      const relation = $(element);
      if (!/^Made by\s*:/i.test(normalizeText(relation.text()))) return;
      relation.find('a[href]').each((__, anchor) => {
        const href = $(anchor).attr('href') || '';
        const fragment = href.match(/#(e-[^#]+)$/)?.[1];
        const recipeName = normalizeText($(anchor).text());
        if (!fragment || !recipeName) return;
        item.madeBy.push({ domId: fragment, recipeName });
      });
    });

    if (byId.has(id)) fail(`Items 中 item_id 重复: ${id}`);
    items.push(item);
    byId.set(id, item);
    byName.set(name, item);
    if (id) byDomId.set(id, item);
  }
  return { items, byId, byName, byDomId };
}

function parseRecipeTitle(title) {
  const match = title.match(/\s*\(makes\s+(\d+(?:\.\d+)?)\)\s*$/i);
  return {
    name: normalizeText(match ? title.slice(0, match.index) : title),
    quantity: match ? Number(match[1]) : 1,
  };
}

function parseIngredients(record) {
  const { row, $, name } = record;
  const list = row.find('ul.mdc-c').first();
  if (!list.length) return [];
  const ingredients = [];
  list.children('li.mdc-i').each((_, element) => {
    const line = $(element);
    const amountText = normalizeText(line.find('em').first().text());
    const amountMatch = amountText.match(/^(\d+(?:\.\d+)?)\s*[×x]?$/i);
    if (!amountMatch) fail(`配方 ${name} 的材料数量无法解析: ${amountText || '(空)'}`);
    const link = line.find('a').first().clone();
    link.find('em, img').remove();
    const ingredientName = normalizeText(link.text());
    if (!ingredientName) fail(`配方 ${name} 有材料缺少名称。`);
    ingredients.push({ item_name: ingredientName, quantity: Number(amountMatch[1]) });
  });
  return ingredients;
}

function parseTimeTool(text, recipeName) {
  const valueText = text.replace(/^Time\s*:\s*/i, '');
  const timeMatch = valueText.match(/^(\d+(?:\.\d+)?)/);
  if (!timeMatch) fail(`配方 ${recipeName} 的 Time 行无法解析: ${text}`);
  const result = { time: Number(timeMatch[1]) };
  const toolMatch = valueText.match(/\btool\s+(.+?)\s*\(\s*cost\s+(\d+(?:\.\d+)?)\s*\)/i);
  if (toolMatch) {
    result.tool = normalizeText(toolMatch[1]);
    result.tool_cost = Number(toolMatch[2]);
  } else if (/\btool\b/i.test(valueText)) {
    fail(`配方 ${recipeName} 的 tool/tool_cost 格式无法解析: ${text}`);
  }
  return result;
}

function parseSkillReward(text, recipeName) {
  const value = normalizeText(text.replace(/^Skill reward\s*:\s*/i, ''));
  const match = value.match(/^(.+?)\s+(\d+(?:\.\d+)?)$/);
  if (!match) fail(`配方 ${recipeName} 的 Skill reward 行无法解析: ${text}`);
  return { skill: normalizeText(match[1]), value: Number(match[2]) };
}

function parseRecipes(records, itemsByName) {
  const recipes = [];
  const unmatchedRecipes = [];
  const byDomId = new Map();
  const byTitle = new Map();

  for (const record of records) {
    const { row, $, name, id } = record;
    const title = parseRecipeTitle(name);
    const recipe = {
      recipe_type: 'villager',
      ingredients: parseIngredients(record),
      outputs: [{ item_name: title.name, quantity: title.quantity }],
      buildings: [],
      source_urls: [itemUrl, craftingUrl],
      domId: id,
      title: name,
    };

    row.find('p.mdc-l').each((_, element) => {
      const text = normalizeText($(element).text());
      if (/^Time\s*:/i.test(text)) Object.assign(recipe, parseTimeTool(text, name));
      else if (/^Skill reward\s*:/i.test(text)) recipe.skill_reward = parseSkillReward(text, name);
      else if (/^Technology\s*:/i.test(text)) recipe.unlock_tech = text.replace(/^Technology\s*:\s*/i, '');
    });
    for (const ingredient of recipe.ingredients) {
      if (!itemsByName.has(ingredient.item_name)) {
        fail(`配方材料无法匹配 Items: ${name} -> ${ingredient.item_name}`);
      }
    }
    if (!itemsByName.has(title.name)) {
      unmatchedRecipes.push(recipe);
      continue;
    }
    recipes.push(recipe);
    if (id) byDomId.set(id, recipe);
    byTitle.set(title.name, recipe);
  }

  return { recipes, unmatchedRecipes, byDomId, byTitle };
}

function addMissingMadeByOutputs(items, recipesByDomId, recipesByTitle) {
  for (const item of items) {
    for (const relation of item.madeBy) {
      const recipe = recipesByDomId.get(relation.domId) || recipesByTitle.get(relation.recipeName);
      if (!recipe) fail(`Items Made by 关联的配方无法匹配 Crafting: ${item.item_name} -> ${relation.recipeName}`);
      if (recipe.outputs.some(output => output.item_name === item.item_name)) continue;
      recipe.outputs.push({ item_name: item.item_name, quantity: null });
      if (!item.review.flags.includes('missing')) item.review.flags.push('missing');
      const note = '配方正文未列出该产物及数量';
      if (!item.review.note.includes(note)) {
        item.review.note = item.review.note ? `${item.review.note}；${note}` : note;
      }
    }
  }
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function makeMatchers(lists) {
  const candidates = [
    ...lists.Buildings.map(name => ({ name, canonical: name, kind: 'building' })),
    ...lists.Facilities.map(name => ({ name, canonical: name, kind: 'facility' })),
    ...lists.Aliases.map(({ alias, canonical }) => ({ name: alias, canonical, kind: 'building' })),
  ].sort((a, b) => b.name.length - a.name.length);
  return candidates.map(candidate => {
    const requireThe = /^(Well|Mine)$/i.test(candidate.name);
    const phrase = `${requireThe ? 'the\\s+' : ''}${escapeRegExp(candidate.name)}(?:\\s+(?:I|II|III))?`;
    return { ...candidate, regex: new RegExp(`(?<![\\p{L}\\p{N}-])${phrase}(?![\\p{L}\\p{N}-])`, 'giu') };
  });
}

const templatePatterns = [
  ['Crafted at/in', /\bCrafted\s+(?:at|in)\b/i],
  ['Smelted from … at', /\bSmelted\s+from\b.+\bat\b/i],
  ['Created in/by … in', /\bCreated\s+(?:in|by)\b.+\bin\b/i],
  ['Mined from', /\bMined\s+from\b/i],
  ['Harvested', /\bHarvested\b/i],
  ['Collected from', /\bCollected\s+from\b/i],
  ['Brewed at', /\bBrewed\s+at\b/i],
  ['Baked at', /\bBaked\s+at\b/i],
  ['Prepared at', /\bPrepared\s+at\b/i],
  ['Cooked in', /\bCooked\s+in\b/i],
  ['Fermented from', /\bFermented\s+from\b/i],
  ['Squeezed in', /\bSqueezed\s+in\b/i],
  ['Produced at', /\bProduced\s+at\b/i],
  ['Obtained from/with', /\bObtained\s+(?:from|with)\b/i],
  ['Created by … on/in', /\bCreated\s+by\b.+\b(?:on|in)\b/i],
  ['Crafted from … at/in/on/using/in', /\bCrafted\s+from\b.+\b(?:at|in|on|using)\b/i],
];

const usageStart = /^\s*Can\s+be\s+(?:used|consumed|smelted|cooked|combined)\b/i;

function splitDescription(description) {
  return description.split(/[.;]+/).map(sentence => sentence.trim()).filter(Boolean);
}

function matchesInSentence(sentence, matchers) {
  const found = [];
  for (const matcher of matchers) {
    matcher.regex.lastIndex = 0;
    let match;
    while ((match = matcher.regex.exec(sentence))) {
      found.push({ ...matcher, start: match.index, end: matcher.regex.lastIndex });
    }
  }
  found.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  const selected = [];
  for (const candidate of found) {
    if (!selected.some(existing => candidate.start < existing.end && candidate.end > existing.start)) {
      selected.push(candidate);
    }
  }
  return selected.sort((a, b) => a.start - b.start);
}

function getTemplate(sentence) {
  return templatePatterns.find(([, regex]) => regex.test(sentence))?.[0] || null;
}

function normalizeTemplate(sentence, matches) {
  let result = sentence;
  for (const match of [...matches].sort((a, b) => b.start - a.start)) {
    result = result.slice(0, match.start) + (match.kind === 'building' ? '<Building>' : '<Facility>') + result.slice(match.end);
  }
  return normalizeText(result);
}

function extractBuildings(items, lists) {
  const matchers = makeMatchers(lists);
  const reviewRows = [];
  const unmatchedRows = [];

  for (const item of items) {
    const buildings = [];
    const matchedTemplates = new Set();
    let matchedAnyName = false;
    let matchedAnyTemplate = false;

    for (const sentence of splitDescription(item.description)) {
      const matches = matchesInSentence(sentence, matchers);
      if (matches.length) matchedAnyName = true;
      const template = getTemplate(sentence);
      const isUsage = usageStart.test(sentence);
      if (!template || isUsage) continue;
      matchedAnyTemplate = true;
      matchedTemplates.add(normalizeTemplate(sentence, matches));
      for (const match of matches) {
        if (match.kind === 'building' && !buildings.includes(match.canonical)) buildings.push(match.canonical);
      }
    }

    item.buildings = buildings;
    if (!matchedAnyTemplate) {
      const note = 'item.buildings 未自动识别，需人工核对';
      item.review.note = item.review.note ? `${item.review.note}；${note}` : note;
    }
    reviewRows.push({
      item_id: item.item_id,
      item_name: item.item_name,
      description: item.description,
      buildings,
      templates: [...matchedTemplates],
      unmatchedTemplate: !matchedAnyTemplate,
      matchedAnyName,
    });
    if (!matchedAnyName) unmatchedRows.push({ item_id: item.item_id, item_name: item.item_name, description: item.description });
  }
  return { reviewRows, unmatchedRows };
}

function markdownCell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');
}

function renderBuildingsReview(rows) {
  const lines = [
    '# Buildings extraction review',
    '',
    '| item_id | 物品名 | 描述原文 | 提取的 buildings | 命中模板 | 未命中任何模板 |',
    '|---|---|---|---|---|---|',
  ];
  for (const row of rows) {
    lines.push(`| ${markdownCell(row.item_id)} | ${markdownCell(row.item_name)} | ${markdownCell(row.description)} | ${markdownCell(JSON.stringify(row.buildings))} | ${markdownCell(row.templates.join('; '))} | ${row.unmatchedTemplate ? '是' : '否'} |`);
  }
  return `${lines.join('\n')}\n`;
}

function renderUnmatchedItems(rows) {
  const lines = ['# Items without building or facility name matches', '', '| item_id | 物品名 | 描述原文 |', '|---|---|---|'];
  for (const row of rows) lines.push(`| ${markdownCell(row.item_id)} | ${markdownCell(row.item_name)} | ${markdownCell(row.description)} |`);
  return `${lines.join('\n')}\n`;
}

function renderUnmatchedRecipes(recipes) {
  const lines = [
    '# Unmatched recipes',
    '',
    '| li id | 产出名 | 材料 | tool | time | skill_reward | unlock_tech |',
    '|---|---|---|---|---|---|---|',
  ];
  for (const recipe of recipes) {
    const outputs = recipe.outputs.map(output => output.item_name).join(', ');
    const materials = recipe.ingredients.map(item => `${item.item_name} × ${item.quantity}`).join('; ') || '—';
    const tool = recipe.tool ? `${recipe.tool}${recipe.tool_cost === undefined ? '' : ` (cost ${recipe.tool_cost})`}` : '—';
    const skill = recipe.skill_reward ? `${recipe.skill_reward.skill} ${recipe.skill_reward.value}` : '—';
    lines.push(`| ${markdownCell(recipe.domId)} | ${markdownCell(outputs)} | ${markdownCell(materials)} | ${markdownCell(tool)} | ${recipe.time ?? '—'} | ${markdownCell(skill)} | ${markdownCell(recipe.unlock_tech ?? '—')} |`);
  }
  return `${lines.join('\n')}\n`;
}

function buildOutputItems(items, recipes) {
  for (const recipe of recipes) {
    for (const output of recipe.outputs) {
      const item = items.find(entry => entry.item_name === output.item_name);
      if (!item) fail(`配方产出无法匹配 Items: ${recipe.title} -> ${output.item_name}`);
      const { domId, title, ...recipeData } = recipe;
      item.recipes.push(JSON.parse(JSON.stringify(recipeData)));
    }
  }
  return items.map(({ description, madeBy, ...item }) => item);
}

function writeOutput(filePath, contents) {
  fs.writeFileSync(filePath, contents, 'utf8');
}

function main() {
  const itemsHtml = readText(path.join(inputDir, 'items.htm'));
  const craftingHtml = readText(path.join(inputDir, 'crafting.htm'));
  const buildingsText = readText(path.join(inputDir, 'buildings.txt'));
  const sourceName = normalizeText(cheerio.load(itemsHtml)('title').first().text());
  if (!sourceName) fail('items.htm 缺少页面标题，无法填写 source.name。');
  const lists = readNameLists(buildingsText);
  const itemRecords = parseHtmlRecords(itemsHtml, 'items.htm');
  const recipeRecords = parseHtmlRecords(craftingHtml, 'crafting.htm');
  if (itemRecords.length !== 618) fail(`items.htm 条目数应为 618，实际为 ${itemRecords.length}。`);
  if (recipeRecords.length !== 392) fail(`crafting.htm 条目数应为 392，实际为 ${recipeRecords.length}。`);

  const { items, byName } = parseItems(itemRecords, sourceName);
  const { recipes, unmatchedRecipes, byDomId: recipesByDomId, byTitle } = parseRecipes(recipeRecords, byName);
  addMissingMadeByOutputs(items, recipesByDomId, byTitle);
  const { reviewRows, unmatchedRows } = extractBuildings(items, lists);
  const jsonItems = buildOutputItems(items, recipes);
  const fullPath = path.join(outputDir, 'initial-items-draft.json');
  const reviewPath = path.join(outputDir, 'buildings-review.md');
  const unmatchedPath = path.join(outputDir, 'unmatched-items.md');
  const unmatchedRecipesPath = path.join(outputDir, 'unmatched-recipes.md');

  writeOutput(fullPath, `${JSON.stringify(jsonItems, null, 2)}\n`);
  writeOutput(reviewPath, renderBuildingsReview(reviewRows));
  writeOutput(unmatchedPath, renderUnmatchedItems(unmatchedRows));
  writeOutput(unmatchedRecipesPath, renderUnmatchedRecipes(unmatchedRecipes));
  console.log(`Parsed ${items.length} items and ${recipes.length} recipes. Skipped ${unmatchedRecipes.length} unmatched recipe${unmatchedRecipes.length === 1 ? '' : 's'} (see unmatched-recipes.md).`);
  console.log(`Wrote ${path.relative(projectRoot, fullPath)}, ${path.relative(projectRoot, reviewPath)}, ${path.relative(projectRoot, unmatchedPath)}, and ${path.relative(projectRoot, unmatchedRecipesPath)}.`);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
