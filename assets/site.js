/* PRESTIGE. Собрано tools/build_site.mjs из calc.mjs, config.mjs и app.js. Не править вручную. */
(function () {
'use strict';
const C = (function () {

const NBSP = ' ';

function rub(n) {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP) + NBSP + '₽';
}

function priceText(s, qty = 1) {
  if (s.price == null) return 'цена по запросу';
  return (s.from ? 'от' + NBSP : '') + rub(s.price * qty);
}

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
function ruDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function plural(n, forms) {
  const a = n % 100, b = n % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b === 1) return forms[0];
  if (b >= 2 && b <= 4) return forms[1];
  return forms[2];
}

function index(cfg) {
  const byId = new Map(cfg.services.map((s) => [s.id, s]));
  return byId;
}

function emptyState() {
  return { items: [], model: '', time: '', question: '' };
}

function has(state, id) {
  return state.items.some((i) => i.id === id);
}

function drop(state, ids) {
  const removed = state.items.filter((i) => ids.includes(i.id)).map((i) => i.id);
  state.items = state.items.filter((i) => !ids.includes(i.id));
  return removed;
}

function conflictsOf(cfg, id) {
  const s = index(cfg).get(id);
  const out = new Set();
  if (s.group) cfg.services.filter((x) => x.group === s.group && x.id !== id).forEach((x) => out.add(x.id));
  for (const alt of cfg.rules.alternatives) {
    if (alt.a.includes(id)) alt.b.forEach((x) => out.add(x));
    if (alt.b.includes(id)) alt.a.forEach((x) => out.add(x));
  }
  return [...out];
}

function add(state, cfg, id, opts = {}) {
  const byId = index(cfg);
  const s = byId.get(id);
  if (!s) throw new Error('Нет услуги ' + id);
  if (has(state, id)) return [{ type: 'exists', id }];
  const changes = [];
  for (const inc of cfg.rules.includes) {
    if (inc.items.includes(id) && has(state, inc.pack)) {
      return [{ type: 'included', id, pack: inc.pack, why: inc.why }];
    }
  }
  const removed = drop(state, conflictsOf(cfg, id));
  if (removed.length) changes.push({ type: 'replaced', id, removed });
  for (const inc of cfg.rules.includes) {
    if (inc.pack === id) {
      const absorbed = drop(state, inc.items);
      if (absorbed.length) changes.push({ type: 'absorbed', id, removed: absorbed, why: inc.why });
    }
  }
  const qty = s.unit ? Math.max(1, Math.min(s.max || 9, opts.qty || 1)) : 1;
  state.items.push({ id, qty, detail: opts.detail || '' });
  changes.unshift({ type: 'added', id });
  return changes;
}

function remove(state, id) {
  return drop(state, [id]).length > 0;
}

function setQty(state, cfg, id, qty) {
  const s = index(cfg).get(id);
  const it = state.items.find((i) => i.id === id);
  if (!it || !s.unit) return;
  it.qty = Math.max(1, Math.min(s.max || 9, qty));
}

function setDetail(state, id, detail) {
  const it = state.items.find((i) => i.id === id);
  if (it) it.detail = detail;
}

function compute(state, cfg) {
  const byId = index(cfg);
  const selected = new Set(state.items.map((i) => i.id));
  const lines = state.items.map((it) => {
    const s = byId.get(it.id);
    const line = { id: it.id, name: s.name, qty: it.qty, detail: it.detail, unit: s.unit, unitForms: s.unitForms, price: s.price, from: !!s.from };
    if (s.price == null) {
      line.status = 'ask';
      line.ask = s.ask || '';
      line.why = s.ask || 'цену уточнит администратор';
    } else {
      const u = cfg.rules.unclear.find((r) => r.item === it.id && selected.has(r.with));
      if (u) {
        line.status = 'unclear';
        line.why = u.why;
      } else {
        line.status = 'priced';
        line.subtotal = s.price * it.qty;
      }
    }
    if (s.detail && !it.detail) line.needsDetail = true;
    return line;
  });
  const priced = lines.filter((l) => l.status === 'priced');
  const known = priced.reduce((a, l) => a + l.subtotal, 0);
  const from = priced.some((l) => l.from);
  const open = lines.filter((l) => l.status !== 'priced');
  return { lines, known, from, hasKnown: priced.length > 0, open, count: lines.length };
}

function totalText(r) {
  if (!r.count) return '';
  if (!r.hasKnown) return 'Стоимость назовёт администратор';
  const sum = (r.from ? 'от' + NBSP : '') + rub(r.known);
  return r.open.length ? `Известная часть: ${sum}` : `Итого по прайсу: ${sum}`;
}

const lower = (t) => (/^[А-ЯЁ][а-яё]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t);

function lineText(l) {
  let t = l.name;
  if (l.unit && l.qty > 1) t += `, ${l.qty} ${plural(l.qty, l.unitForms)}`;
  if (l.detail) t += ` (${l.unit === 'элемент' ? 'деталь' : 'уточнение'}: ${l.detail})`;
  else if (l.needsDetail) t += ' (деталь уточню)';
  if (l.status === 'priced') {
    t += `: ${l.from ? 'от' + NBSP : ''}${rub(l.subtotal)}`;
    if (l.qty > 1) t += ` (${l.from ? 'от' + NBSP : ''}${rub(l.price)} за ${l.unitForms[0]})`;
  } else if (l.status === 'unclear') {
    t += `: ${l.from ? 'от' + NBSP : ''}${rub(l.price * l.qty)} по прайсу, ${l.why}`;
  } else {
    t += ': цену уточнить';
  }
  return t;
}

function message(state, cfg) {
  const r = compute(state, cfg);
  const site = cfg.site;
  const out = [];
  out.push(`Здравствуйте! Хочу приехать в ${site.name} на ${site.streetTo}.`);
  if (r.count) {
    out.push('');
    out.push('Услуги:');
    r.lines.forEach((l, i) => out.push(`${i + 1}. ${lineText(l)}`));
    out.push('');
    if (r.hasKnown) {
      const sum = (r.from ? 'от' + NBSP : '') + rub(r.known);
      out.push(`${r.open.length ? 'Известная часть стоимости' : 'Сумма по прайсу'}: ${sum} (по ${cfg.prices.source} на ${ruDate(cfg.prices.checkedOn)}).`);
    }
    const noPrice = r.open.filter((l) => l.status === 'ask' && !l.ask).map((l) => lower(l.name));
    const custom = r.open.filter((l) => l.status === 'ask' && l.ask).map((l) => l.ask);
    const unclear = r.open.filter((l) => l.status === 'unclear').map((l) => lower(l.name));
    if (noPrice.length) out.push(`Уточните, пожалуйста, цену: ${noPrice.join(', ')}.`);
    if (custom.length) out.push(`Подскажите: ${custom.join('; ')}.`);
    if (unclear.length) out.push(`Нужна совместная цена для: ${unclear.join(', ')}.`);
  } else {
    out.push('');
    out.push('Хочу узнать, что подойдёт для моей машины.');
  }
  if (state.model.trim()) out.push(`Машина: ${state.model.trim()}`);
  if (state.time.trim()) out.push(`Удобное время: ${state.time.trim()}`);
  if (state.question.trim()) out.push(`Вопрос: ${state.question.trim()}`);
  out.push('');
  out.push(state.time.trim() ? 'Подтвердите, пожалуйста, это время или предложите другое.' : 'Подскажите, пожалуйста, когда можно приехать, и подтвердите время.');
  return out.join('\n');
}

function links(cfg, text) {
  const l = cfg.site.links;
  const enc = encodeURIComponent(text);
  return {
    whatsapp: `${l.whatsapp}?text=${enc}`,
    telegram: `${l.telegram}?text=${enc}`,
    vk: l.vkMessages,
    tel: `tel:${cfg.site.phoneE164}`,
  };
}

function describeChanges(changes, cfg) {
  const byId = index(cfg);
  const name = (id) => byId.get(id).name;
  const parts = [];
  for (const c of changes) {
    if (c.type === 'added') parts.push(`Добавлено: ${name(c.id)}.`);
    if (c.type === 'exists') parts.push(`${name(c.id)} уже в обращении.`);
    if (c.type === 'included') parts.push(`${name(c.id)}: ${c.why}, отдельно не добавляем.`);
    if (c.type === 'replaced') parts.push(`Заменили: ${c.removed.map(name).join(', ')}.`);
    if (c.type === 'absorbed') parts.push(`Убрали ${c.removed.map(name).join(', ')}: ${c.why}.`);
  }
  return parts.join(' ');
}

return { rub, priceText, ruDate, plural, index, emptyState, add, remove, setQty, setDetail, compute, totalText, lower, message, links, describeChanges };
})();

const config = {
  site: {
    name: 'PRESTIGE',
    kind: 'Автомоечный комплекс и детейлинг-студия',
    city: 'Тула',
    street: 'ул. Пролетарская, 1А',
    streetShort: 'Пролетарская, 1А',
    streetTo: 'Пролетарскую, 1А',
    phone: '+7 (919) 071-71-01',
    phoneE164: '+79190717101',
    hours: 'Ежедневно 9:00-21:00, по записи',
    links: {
      yandexMaps: 'https://yandex.ru/maps/org/prestizh/83568429802/',
      yandexRoute: 'https://yandex.ru/maps/?rtext=~54.196541%2C37.632736&rtt=auto',
      yandexReviews: 'https://yandex.ru/maps/org/prestizh/83568429802/reviews/',
      gis2: 'https://2gis.ru/tula/firm/70000001033159163',
      vk: 'https://vk.com/prest1ge71',
      vkMessages: 'https://vk.me/prest1ge71',
      whatsapp: 'https://wa.me/79190717101',
      telegram: 'https://t.me/prestige_tula_71',
      vkPost: 'https://vk.com/wall-167478089_',
    },
    url: 'https://arhipilyhin9-cmd.github.io/prestige-tula/',
  },

  prices: { checkedOn: '2026-12-06', source: 'прайсу ВК' },

  yandex: { rating: '4,4', ratingsCount: 376, reviewsCount: 187, snapshotOn: '2026-12-06' },

  washIncludes: ['Двухфазная мойка кузова', 'Продувка и сушка кузова', 'Коврики салона', 'Пылесос салона', 'Влажная уборка салона'],

  groups: [
    { id: 'wash', title: 'Мойка "Комплекс"' },
    { id: 'polish', title: 'Полировка' },
    { id: 'ceramic', title: 'Керамика' },
    { id: 'dryclean', title: 'Химчистка' },
    { id: 'film', title: 'Антигравийная плёнка' },
    { id: 'request', title: 'Цена по запросу' },
  ],
  services: [
    { id: 'wash-3', cat: 'wash', name: 'Мойка "Комплекс", 3 класс (седан)', short: 'Седан', cls: '3 класс', price: 1450, from: true, group: 'wash-class' },
    { id: 'wash-4', cat: 'wash', name: 'Мойка "Комплекс", 4 класс (кроссовер)', short: 'Кроссовер', cls: '4 класс', price: 1550, from: true, group: 'wash-class' },
    { id: 'wash-5', cat: 'wash', name: 'Мойка "Комплекс", 5 класс (внедорожник)', short: 'Внедорожник', cls: '5 класс', price: 1660, from: true, group: 'wash-class' },
    { id: 'wash-x', cat: 'wash', name: 'Мойка "Комплекс", класс уточнить у администратора', short: 'Не знаю класс', price: null, group: 'wash-class', ask: 'класс машины и цену мойки', hidden: true },

    { id: 'polish-body', cat: 'polish', name: 'Полировка кузова, комплексная', price: 10000, from: true },
    { id: 'polish-windshield', cat: 'polish', name: 'Полировка лобового стекла', price: 10000, from: true },
    { id: 'polish-side', cat: 'polish', name: 'Полировка боковых стёкол', price: 2000, from: true },
    { id: 'polish-lights', cat: 'polish', name: 'Полировка фар', price: 2000, from: true, note: 'убирает мутность пластика' },

    { id: 'ceramic-1', cat: 'ceramic', name: 'Керамика, 1 слой', price: 10000, from: true, group: 'ceramic' },
    { id: 'ceramic-2', cat: 'ceramic', name: 'Керамика, 2 слоя', price: 16000, from: true, group: 'ceramic' },

    { id: 'dc-full', cat: 'dryclean', name: 'Химчистка комплексная', price: 15000, from: true },
    { id: 'dc-seat', cat: 'dryclean', name: 'Химчистка сиденья', price: 500, from: true, unit: 'сиденье', unitForms: ['сиденье', 'сиденья', 'сидений'], max: 9 },
    { id: 'dc-ceiling', cat: 'dryclean', name: 'Химчистка потолка (со стойками)', price: 5000, from: true },
    { id: 'dc-carpet', cat: 'dryclean', name: 'Химчистка ковролина', price: 5000, from: true },
    { id: 'dc-floor', cat: 'dryclean', name: 'Химчистка места пола', price: 730, from: true, unit: 'место пола', unitForms: ['место пола', 'места пола', 'мест пола'], max: 6 },
    { id: 'dc-door', cat: 'dryclean', name: 'Химчистка двери', price: 300, from: true, unit: 'дверь', unitForms: ['дверь', 'двери', 'дверей'], max: 6 },

    { id: 'film-full', cat: 'film', name: 'Антигравийная плёнка, комплексная оклейка', price: 200000, from: true },
    { id: 'film-zones', cat: 'film', name: 'Оклейка зон риска', price: 50000, from: true,
      zones: ['капот', 'крылья', 'фары', 'зеркала', 'стойки', 'пространство под дверными ручками', 'участок крыши'] },
    { id: 'film-taxi', cat: 'film', name: 'Оклейка такси без порогов', price: 25000, from: false },
    { id: 'film-element', cat: 'film', name: 'Оклейка элемента', price: 1000, from: true, unit: 'элемент', unitForms: ['элемент', 'элемента', 'элементов'], max: 9, detail: true },
    { id: 'film-lights', cat: 'film', name: 'Оклейка фар плёнкой', price: 5000, from: false, note: 'защищает от сколов, мутность не убирает' },

    { id: 'rq-wheels', cat: 'request', name: 'Чистка дисков', price: null },
    { id: 'rq-engine', cat: 'request', name: 'Мойка двигателя', price: null },
    { id: 'rq-plastic', cat: 'request', name: 'Полировка пластика салона', price: null },
    { id: 'rq-leather', cat: 'request', name: 'Кондиционирование кожи', price: null },
    { id: 'rq-quartz', cat: 'request', name: 'Кварцевое покрытие кузова', price: null },
    { id: 'rq-glass-in', cat: 'request', name: 'Обработка стёкол внутри', price: null },
    { id: 'rq-wax', cat: 'request', name: 'Твёрдый воск', price: null },
    { id: 'rq-vinyl', cat: 'request', name: 'Оклейка винилом', price: null },
    { id: 'rq-ad', cat: 'request', name: 'Реклама на кузове', price: null },
    { id: 'rq-presale', cat: 'request', name: 'Предпродажная подготовка', price: null },
    { id: 'rq-moto', cat: 'request', name: 'Мотоцикл: подобрать услугу', price: null, ask: 'какая услуга подойдёт для мотоцикла' },
    { id: 'rq-cert', cat: 'request', name: 'Подарочный сертификат', price: null, ask: 'номиналы и условия сертификата' },
  ],

  rules: {
    alternatives: [
      { a: ['dc-full'], b: ['dc-seat', 'dc-door', 'dc-floor', 'dc-ceiling', 'dc-carpet'] },
      { a: ['film-full'], b: ['film-zones', 'film-taxi', 'film-element', 'film-lights'] },
      { a: ['film-zones'], b: ['film-taxi'] },
    ],
    includes: [{ pack: 'film-zones', items: ['film-lights'], why: 'фары входят в пакет зон риска' }],
    unclear: [
      { with: 'polish-body', item: 'polish-lights', why: 'совместную цену с комплексной полировкой уточнит администратор' },
      { with: 'film-zones', item: 'film-element', why: 'совместную цену с пакетом зон риска уточнит администратор' },
      { with: 'film-taxi', item: 'film-element', why: 'совместную цену с оклейкой такси уточнит администратор' },
      { with: 'film-taxi', item: 'film-lights', why: 'совместную цену с оклейкой такси уточнит администратор' },
    ],
  },

  cover: {
    post: 336, work: 'w336',
    overall: { img: 'cv-ov', alt: 'Белый пикап RAM 1500 в боксе PRESTIGE: лампы под потолком, белая плитка, их отражения на капоте' },
    detail: { img: 'cv-dt', alt: 'Капот того же пикапа крупно: полосы света от ламп ровно лежат на лаке' },
    caption: 'Детейлинг RAM 1500: коррекция ЛКП, керамика, комплексная химчистка',
  },

  tasks: [
    {
      id: 'salon', title: 'Салон', photo: 'p319_8', work: 'w319',
      alt: 'Спинка переднего сиденья Skoda до химчистки, в пыли и пятнах, и после',
      caption: 'Skoda до и после комплексной химчистки',
      lead: 'Весь салон сразу или только нужные места. Комплексная химчистка и отдельные места вместе не складываются: выберите что-то одно.',
      rows: ['dc-full', 'dc-seat', 'dc-door', 'dc-floor', 'dc-ceiling', 'dc-carpet'],
      ask: ['rq-plastic', 'rq-leather'],
      question: 'Салон: подскажите, что подойдёт и сколько будет стоить.',
    },
    {
      id: 'body', title: 'Кузов и защита', photo: 'p342_4', work: 'w342',
      alt: 'Задняя стойка серой Toyota: до работы лак тусклый, после в нём чётко отражаются облака',
      caption: 'Toyota до и после коррекции ЛКП и керамики',
      lead: 'Полировка возвращает лаку блеск, керамика защищает покрытие после неё. Керамику выбирают в один или два слоя.',
      rows: ['polish-body', 'ceramic-1', 'ceramic-2'],
      ask: ['rq-wax', 'rq-quartz'],
      question: 'Кузов: подскажите, что подойдёт и сколько будет стоить.',
    },
    {
      id: 'glass', title: 'Фары и стёкла', photo: 'p314_0', work: 'w314',
      alt: 'Фара Chevrolet до полировки, мутная, и после, прозрачная',
      caption: 'Chevrolet до и после полировки фар',
      lead: 'Мутные фары полируют. Плёнка на фарах защищает их от сколов, мутность она не убирает. Это две разные услуги.',
      lights: ['polish-lights', 'film-lights'],
      rows: ['polish-windshield', 'polish-side'],
      ask: ['rq-glass-in'],
      question: 'Фары и стёкла: подскажите, что подойдёт и сколько будет стоить.',
    },
    {
      id: 'film', title: 'Плёнка', photo: 'p207_0', work: 'w207',
      alt: 'Audi Q5 в боксе: на капот и фары нанесена прозрачная плёнка',
      caption: 'Audi Q5: оклейка зон риска плёнкой UnionDelta',
      lead: 'Пакет "Зоны риска" закрывает семь мест, куда чаще всего летят камни и где кузов трут руками. Фары в нём уже есть.',
      zones: 'film-zones',
      rows: ['film-full', 'film-taxi', 'film-element', 'film-lights'],
      ask: ['rq-vinyl', 'rq-ad'],
      question: 'Плёнка: подскажите, что подойдёт и сколько будет стоить.',
    },
  ],

  workGroups: [
    { id: 'body', title: 'Кузов и керамика' },
    { id: 'salon', title: 'Салон' },
    { id: 'glass', title: 'Фары и стёкла' },
    { id: 'film', title: 'Плёнка' },
    { id: 'wash', title: 'Мойка и диски' },
  ],
  beforeAfter: {
    p319_8: ['lr', 'small'], p319_1: ['tb', 'small'], p314_0: ['tb', 'small'], p314_2: ['tb', 'small'], p342_4: ['tb', 'small'],
    p326_0: ['tb', 'small'], p317_0: ['tb', 'small'], p317_2: ['lr', 'small'], p323_0: ['tb', 'small'],
    p350_1: ['lr', 'none'], p350_4: ['tb', 'none'], p235_4: ['lr', 'none'], p235_2: ['tb', 'none'],
  },
  works: [
    { id: 'w336', post: 336, g: 'body', car: 'RAM 1500', ops: 'Коррекция ЛКП, керамика, комплексная химчистка', featured: true,
      svc: ['polish-body', 'ceramic-1', 'ceramic-2', 'dc-full'],
      photos: [
        ['p336_2', 'Белый пикап RAM 1500 сбоку в боксе после работы'],
        ['cv-dt', 'Капот крупно: полосы света от ламп ровно лежат на лаке'],
        ['p336_7', 'Салон пикапа после химчистки: чёрная кожа передних сидений'],
        ['p336_6', 'Колесо пикапа после работы'],
      ] },
    { id: 'w342', post: 342, g: 'body', car: 'Toyota', ops: 'Коррекция ЛКП и керамика', featured: true,
      svc: ['polish-body', 'ceramic-1', 'ceramic-2'],
      pair: [['p342_2a', 'До', 'Дверь Toyota до работы: серый лак, отражения размыты'], ['p342_2b', 'После', 'Дверь Toyota после работы: в лаке чётко отражаются облака и соседнее здание']],
      photos: [['p342_4', 'Задняя стойка Toyota до и после: коллаж студии']] },
    { id: 'w319', post: 319, g: 'salon', car: 'Skoda', ops: 'Комплексная химчистка, до и после', featured: true,
      svc: ['dc-full', 'dc-seat', 'dc-floor'],
      photos: [['p319_8', 'Спинка сиденья Skoda до и после химчистки'], ['p319_1', 'Коврик Skoda до и после химчистки']] },
    { id: 'w314', post: 314, g: 'glass', car: 'Chevrolet', ops: 'Полировка фар, до и после', featured: true,
      svc: ['polish-lights'],
      photos: [['p314_0', 'Фара Chevrolet до и после полировки'], ['p314_2', 'Фара Chevrolet крупно до и после полировки']] },
    { id: 'w207', post: 207, g: 'film', car: 'Audi Q5', ops: 'Коррекция ЛКП и оклейка зон риска плёнкой UnionDelta', featured: true,
      svc: ['film-zones', 'polish-body'],
      photos: [['p207_0', 'Audi Q5 в боксе с прозрачной плёнкой на капоте и фарах'], ['p207_5', 'Плёнку подгоняют по краю фары']] },
    { id: 'w367', post: 367, g: 'wash', car: '', ops: 'Глубокая чистка колёс, до и после', featured: true,
      svc: ['rq-wheels'],
      photos: [['p367_0', 'Колёсный диск: левая половина до чистки, правая после']] },

    { id: 'w350', post: 350, g: 'body', car: 'KIA', ops: 'Коррекция ЛКП и керамика, до и после',
      svc: ['polish-body', 'ceramic-1', 'ceramic-2'],
      photos: [['p350_1', 'Белая дверь KIA до и после: после работы в ней чётко отражается здание'], ['p350_4', 'Порог и дверь KIA до и после']] },
    { id: 'w360', post: 360, g: 'salon', car: '', ops: 'Уборка салона до и после: матовая полировка пластика, кондиционер кожи',
      svc: ['rq-plastic', 'rq-leather'],
      photos: [['p360_0', 'Передняя часть салона до и после уборки']] },
    { id: 'w224', post: 224, g: 'film', car: '', ops: 'Оклейка фар антигравийной плёнкой UnionDelta',
      svc: ['film-lights'],
      photos: [['p224_1', 'Мастер разглаживает плёнку на фаре'], ['p224_3', 'Фара после оклейки плёнкой']] },
    { id: 'w326', post: 326, g: 'glass', car: 'Nissan', ops: 'Полировка стекла, до и после',
      svc: ['polish-windshield', 'polish-side'],
      photos: [['p326_0', 'Лобовое стекло Nissan до и после полировки']] },
    { id: 'w317', post: 317, g: 'wash', car: 'Toyota', ops: 'Мойка двигателя и глубокая чистка кузова, до и после',
      svc: ['rq-engine'],
      photos: [['p317_0', 'Подкапотное пространство Toyota до и после мойки'], ['p317_2', 'Крыло Toyota до и после чистки кузова']] },
    { id: 'w235', post: 235, g: 'salon', car: '', ops: 'Химчистка салона, до и после',
      svc: ['dc-full', 'dc-seat'],
      photos: [['p235_4', 'Заднее сиденье до и после химчистки'], ['p235_2', 'Пол у педалей до и после химчистки']] },
    { id: 'w352', post: 352, g: 'body', car: 'BMW X1', ops: 'Полировка кузова и керамический состав',
      svc: ['polish-body', 'ceramic-1', 'ceramic-2'],
      photos: [['p352_0', 'Белый BMW X1 на площадке после работы, номер размыт']] },
    { id: 'w276', post: 276, g: 'salon', car: 'Mercedes', ops: 'Твёрдый воск кузова, химчистка двух сидений и пола, керамика сидений',
      svc: ['dc-seat', 'dc-floor', 'rq-wax'],
      photos: [['p276_4', 'Светлый кожаный салон Mercedes'], ['p276_0', 'Серый Mercedes на площадке после работы']] },
    { id: 'w221', post: 221, g: 'film', car: '', ops: 'Оклейка зеркал антигравийной плёнкой UnionDelta',
      svc: ['film-element'],
      photos: [['p221_1', 'Мастер наносит плёнку на зеркало'], ['p221_3', 'Зеркало после оклейки']] },
    { id: 'w323', post: 323, g: 'body', car: 'Nissan', ops: 'Глубокая чистка кузова, до и после',
      svc: [],
      photos: [['p323_0', 'Бампер и фара белого Nissan до и после глубокой чистки']] },
    { id: 'w297', post: 297, g: 'wash', car: 'Land Rover', ops: 'Трёхфазная мойка, мойка двигателя, гидрофобное покрытие, чистка дисков, керамика на лобовое и два боковых стекла',
      svc: ['rq-engine', 'rq-wheels'],
      photos: [['p297_4', 'Диск Land Rover после чистки']] },
    { id: 'w307', post: 307, g: 'body', car: '', ops: 'Глубокая чистка кузова, коррекция PPF, керамика, химчистка водительского сиденья',
      svc: ['dc-seat'],
      photos: [['p307_0', 'Белый кроссовер на площадке после работы'], ['p307_4', 'Светлое кожаное водительское сиденье после химчистки']] },
    { id: 'w304', post: 304, g: 'body', car: '', ops: 'Коррекция ЛКП и твёрдый воск',
      svc: ['polish-body', 'rq-wax'],
      photos: [['p304_1', 'Синий кузов после коррекции ЛКП: в двери отражаются облака']] },
    { id: 'w365', post: 365, g: 'wash', car: 'Mercedes', ops: 'Комплекс с чисткой багажника',
      svc: [],
      photos: [['p365_0', 'Чёрный Mercedes в боксе после мойки'], ['p365_1', 'Салон Mercedes после комплекса']] },
    { id: 'w233', post: 233, g: 'glass', car: '', ops: 'Восстановление противотуманных фар',
      svc: [],
      photos: [['p233_0', 'Две противотуманные фары после восстановления']] },
    { id: 'w337', post: 337, g: 'wash', car: '', ops: 'Трёхфазная мойка кузова',
      svc: [],
      photos: [['p337_2', 'Серый кроссовер на площадке после мойки']] },
    { id: 'w288', post: 288, g: 'film', car: '', ops: 'Передний и задний бамперы в виниловой плёнке',
      svc: ['rq-vinyl'],
      photos: [['p288_1', 'Передний бампер в чёрной виниловой плёнке']] },
  ],

  reviews: [
    { id: 'Я054', author: 'Елена Н.', date: '2024-06-05', text: 'Перед мойкой осмотрели машину, очень аккуратно предложили сделать хим чистку проблемных мест(нашли пятно от кофе, про которое я сама забыла).' },
    { id: 'Я006', author: 'Ëкуб Бегназаров', date: '2026-08-22', text: 'Администратор сразу предложила чай или кофе и грамотно выявила что нужно делать в автомобиле.' },
    { id: 'Я023', author: 'Артем Гуральник', date: '2025-05-23', text: 'Полировку кузова решил делать в этом же месте. Сделали быстро и качественно.' },
    { id: 'Я043', author: 'Елена Э.', date: '2024-12-23', text: 'Отмывали и оклеивали авто в пленку. Качество на высоте!' },
  ],

  visit: {
    photo: 'p286_1', alt: 'Белое двухэтажное здание студии на Пролетарской, 1А: ворота боксов и входная дверь, перед ними на площадке белый кроссовер',
    facts: [
      ['Где', 'Тула, ул. Пролетарская, 1А'],
      ['Когда', '{hours}'], // подставляется из site.hours
      ['Мойка', '3 моечные зоны'],
      ['Пока ждёте', 'Зона ожидания: чай, кофе, Wi-Fi'],
      ['Оплата', 'Картой, наличными или по QR'],
    ],
  },
};

const cfg = config;
const MAN = {"p336_2":{"w":1536,"h":2048,"widths":[480,800,1200]},"cv-dt":{"w":1536,"h":2048,"widths":[640,960,1280,1536]},"p336_7":{"w":1536,"h":2048,"widths":[480,800,1200]},"p336_6":{"w":1536,"h":2048,"widths":[480,800,1200]},"p342_4":{"w":1536,"h":2048,"widths":[480,800,1200]},"p342_2a":{"w":768,"h":1669,"widths":[480,768]},"p342_2b":{"w":768,"h":1669,"widths":[480,768]},"p319_8":{"w":1536,"h":2048,"widths":[480,800,1200]},"p319_1":{"w":1536,"h":2048,"widths":[480,800,1200]},"p314_0":{"w":1536,"h":2048,"widths":[480,800,1200]},"p314_2":{"w":1536,"h":2048,"widths":[480,800,1200]},"p207_0":{"w":1920,"h":2560,"widths":[480,800,1200]},"p207_5":{"w":1284,"h":2128,"widths":[480,800,1200]},"p367_0":{"w":2560,"h":2560,"widths":[480,800,1200]},"p350_1":{"w":1536,"h":2048,"widths":[480,800,1200]},"p350_4":{"w":1536,"h":2048,"widths":[480,800,1200]},"p360_0":{"w":1080,"h":1742,"widths":[480,800,1080]},"p224_1":{"w":1920,"h":2560,"widths":[480,800,1200]},"p224_3":{"w":1920,"h":2560,"widths":[480,800,1200]},"p326_0":{"w":1536,"h":2048,"widths":[480,800,1200]},"p317_0":{"w":1536,"h":2048,"widths":[480,800,1200]},"p317_2":{"w":1536,"h":2048,"widths":[480,800,1200]},"p235_4":{"w":2560,"h":2560,"widths":[480,800,1200]},"p235_2":{"w":2560,"h":2560,"widths":[480,800,1200]},"p352_0":{"w":1920,"h":2560,"widths":[480,800,1200]},"p276_4":{"w":1920,"h":2560,"widths":[480,800,1200]},"p276_0":{"w":1920,"h":2560,"widths":[480,800,1200]},"p221_1":{"w":1920,"h":2560,"widths":[480,800,1200]},"p221_3":{"w":1920,"h":2560,"widths":[480,800,1200]},"p323_0":{"w":1536,"h":2048,"widths":[480,800,1200]},"p297_4":{"w":1536,"h":2048,"widths":[480,800,1200]},"p307_0":{"w":1536,"h":2048,"widths":[480,800,1200]},"p307_4":{"w":1536,"h":2048,"widths":[480,800,1200]},"p304_1":{"w":1536,"h":2048,"widths":[480,800,1200]},"p365_0":{"w":960,"h":1280,"widths":[480,800,960]},"p365_1":{"w":960,"h":1280,"widths":[480,800,960]},"p233_0":{"w":1440,"h":1439,"widths":[480,800,1200]},"p337_2":{"w":1536,"h":2048,"widths":[480,800,1200]},"p288_1":{"w":1536,"h":2048,"widths":[480,800,1200]}};



const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const NB = ' ';
const byId = C.index(cfg);
const works = new Map(cfg.works.map((w) => [w.id, w]));
const root = document.documentElement;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* ---------- состояние обращения: общее для обложки, услуг, работ и прайса ---------- */
const KEY = 'prestige-enquiry-v1';
function load() {
  const st = Object.assign(C.emptyState(), { work: '' });
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    if (s && Array.isArray(s.items)) {
      st.items = s.items.filter((i) => byId.has(i.id));
      ['model', 'time', 'question', 'work'].forEach((k) => { if (typeof s[k] === 'string') st[k] = s[k]; });
      if (st.work && !works.has(st.work)) st.work = '';
    }
  } catch { /* приватный режим: работаем без сохранения */ }
  return st;
}
const st = load();
const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(st)); } catch { /* без сохранения */ } };

/* ---------- уведомление ---------- */
const toast = $('#toast');
let toastT;
function say(text) {
  if (!text) return;
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { toast.hidden = true; }, 3600);
}

function syncUI() {
  const sel = new Set(st.items.map((i) => i.id));
  $$('[data-add]').forEach((b) => b.setAttribute('aria-pressed', sel.has(b.dataset.add) ? 'true' : 'false'));
  const n = st.items.length;
  $$('[data-count]').forEach((el) => { el.textContent = String(n); el.hidden = !n; });
}
function changed() {
  save();
  syncUI();
  if (sheet.open) renderSheet();
}
function toggleSvc(id) {
  const s = byId.get(id);
  if (st.items.some((i) => i.id === id)) {
    C.remove(st, id);
    say(`Убрано из обращения: ${s.name}.`);
  } else {
    say(C.describeChanges(C.add(st, cfg, id), cfg));
  }
  changed();
}

/* ---------- меню на телефоне ---------- */
const panel = $('#menu-panel');
const menuBtn = $('.menu-btn');
let lastFocus = null;
function openMenu() {
  lastFocus = document.activeElement;
  panel.hidden = false;
  menuBtn.setAttribute('aria-expanded', 'true');
  document.body.style.overflow = 'hidden';
  $('.mp-close', panel).focus();
}
function closeMenu() {
  if (panel.hidden) return;
  panel.hidden = true;
  menuBtn.setAttribute('aria-expanded', 'false');
  document.body.style.overflow = '';
  (lastFocus || menuBtn).focus({ preventScroll: true });
}
menuBtn.addEventListener('click', openMenu);
$('.mp-close', panel).addEventListener('click', closeMenu);
panel.addEventListener('click', (e) => { if (e.target.closest('nav a, [data-book]')) closeMenu(); });
document.addEventListener('keydown', (e) => {
  if (panel.hidden) return;
  if (e.key === 'Escape') closeMenu();
  if (e.key === 'Tab') {
    const f = $$('a, button', panel).filter((x) => x.offsetParent !== null);
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  }
});

/* ---------- меню на ПК: индикатор раздела и прилипание ---------- */
const bar = $('.menubar');
const barLinks = $$('.menubar ul a[data-sec]');
const ind = $('.menubar .ind');
const secs = barLinks.map((a) => [a, a.dataset.sec.split(' ').map((id) => document.getElementById(id)).filter(Boolean)]);
let curSec = undefined;
function setActive(a) {
  if (a === curSec) return;
  curSec = a;
  barLinks.forEach((x) => x.setAttribute('aria-current', x === a ? 'true' : 'false'));
  $$('.menu-panel nav a').forEach((x) => x.setAttribute('aria-current', a && x.getAttribute('href') === a.getAttribute('href') ? 'true' : 'false'));
  placeInd();
}
function placeInd() {
  if (!curSec || !curSec.offsetParent) { ind.style.width = '0px'; return; }
  const r = curSec.getBoundingClientRect();
  const p = ind.parentElement.getBoundingClientRect();
  const cs = getComputedStyle(curSec);
  const l = parseFloat(cs.paddingLeft);
  ind.style.width = `${r.width - l - parseFloat(cs.paddingRight)}px`;
  ind.style.transform = `translateX(${r.left - p.left + l}px)`;
}
function pickSection() {
  const mid = innerHeight * 0.4;
  let cur = null;
  for (const [a, els] of secs) for (const el of els) { const r = el.getBoundingClientRect(); if (r.top <= mid && r.bottom > mid) cur = a; }
  setActive(cur);
  bar.classList.toggle('stuck', scrollY > 52);
}
addEventListener('scroll', pickSection, { passive: true });
addEventListener('resize', () => { curSec = undefined; pickSection(); });
document.fonts?.ready.then(() => { curSec = undefined; pickSection(); });
pickSection();

/* ---------- нижняя панель: после того как основная кнопка записи ушла вверх ---------- */
const dock = $('.dock');
const mainCta = $('[data-main-cta]');
new IntersectionObserver(([en]) => {
  const above = !en.isIntersecting && en.boundingClientRect.bottom < 0;
  dock.classList.toggle('on', above);
  dock.setAttribute('aria-hidden', above ? 'false' : 'true');
  $$('a, button', dock).forEach((x) => { x.tabIndex = above ? 0 : -1; });
}).observe(mainCta);

/* ---------- работы: фильтр и "Показать ещё" ---------- */
const DESK = matchMedia('(min-width: 1024px)').matches;
const PAGE = DESK ? 12 : 6;
const STEP = DESK ? 8 : 6;
const cells = (c) => (!DESK ? 1 : c.classList.contains('wc-lead') ? 4 : c.classList.contains('wc-wide') || c.classList.contains('wc-side') ? 2 : 1);
const fit = (list, limit) => { let u = 0, n = 0; for (const c of list) { if (u + cells(c) > limit) break; u += cells(c); n++; } return n; };
let shown = PAGE;
let group = '';
const moreBtn = $('[data-more]');
function applyWorks() {
  const cards = $$('.wcard');
  const list = cards.filter((c) => !group || c.dataset.g === group);
  cards.forEach((c) => { c.hidden = true; c.classList.remove('wc-first'); });
  const n = fit(list, shown);
  list.forEach((c, i) => { c.hidden = i >= n; });
  const rest = list.length - n;
  moreBtn.hidden = rest <= 0;
  $('.n', moreBtn).textContent = rest > 0 ? `(${fit(list, shown + STEP) - n} из ${rest})` : '';
}
$$('.flt').forEach((b) => b.addEventListener('click', () => {
  group = b.dataset.g;
  shown = PAGE;
  $$('.flt').forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
  applyWorks();
}));
moreBtn.addEventListener('click', () => {
  const before = $$('.wcard').filter((c) => !c.hidden).length;
  shown += STEP;
  applyWorks();
  $$('.wcard').filter((c) => !c.hidden)[before]?.querySelector('a')?.focus({ preventScroll: false });
});
applyWorks();

/* ---------- просмотр работы ---------- */
const viewer = $('#work-dlg');
let viewing = '';
const srcset = (id) => MAN[id].widths.map((w) => `img/${id}-${w}.webp ${w}w`).join(', ');
const pic = (id, alt, sizes) => {
  const m = MAN[id];
  return `<img src="img/${id}-${m.widths[Math.min(1, m.widths.length - 1)]}.webp" srcset="${srcset(id)}" sizes="${sizes}" width="${m.w}" height="${m.h}" alt="${esc(alt)}" loading="lazy">`;
};
const priceOf = (s) => C.priceText(s).replace(/ /g, NB);
function svcRowHTML(id) {
  const s = byId.get(id);
  const unit = s.unit ? ` за${NB}${s.unitForms[0]}` : '';
  return `<li class="row"><span class="r-name">${esc(s.name)}${s.note ? `<span class="r-note">${esc(s.note)}</span>` : ''}</span><span class="r-price">${priceOf(s)}<span class="r-unit">${unit}</span></span><button class="tg" type="button" data-add="${s.id}" aria-pressed="false" aria-label="${esc(s.name)}: добавить в обращение"><span class="tg-plus" aria-hidden="true"></span><span class="tg-t">В обращение</span></button></li>`;
}
function ba(id, html) {
  const b = cfg.beforeAfter[id];
  return b ? `<span class="ba ba-${b[0]} ba-${b[1]}">${html}<span class="ba-l ba-1" aria-hidden="true">До</span><span class="ba-l ba-2" aria-hidden="true">После</span></span>` : html;
}
function openWork(id, fromHash = false) {
  const w = works.get(id);
  if (!w) return;
  viewing = id;
  $('#wv-h').innerHTML = `${w.car ? `<span class="car">${esc(w.car)}</span>: ` : ''}${esc(w.car ? C.lower(w.ops) : w.ops)}`;
  let ph = '';
  if (w.pair) ph += `<div class="wv-pair">${w.pair.map(([pid, lab, alt]) => `<figure>${pic(pid, alt, '(min-width: 1024px) 400px, 50vw')}<figcaption>${lab}</figcaption></figure>`).join('')}</div>`;
  ph += w.photos.map(([pid, alt]) => `<figure>${ba(pid, pic(pid, alt, '(min-width: 1024px) 400px, 100vw'))}</figure>`).join('');
  $('.wv-photos', viewer).innerHTML = ph;
  const svc = $('.wv-svc', viewer);
  svc.hidden = !w.svc.length;
  $('.rows', svc).innerHTML = w.svc.map(svcRowHTML).join('');
  const post = $('.wv-post', viewer);
  post.href = `${cfg.site.links.vkPost}${w.post}`;
  syncUI();
  if (!viewer.open) viewer.showModal();
  viewer.scrollTop = 0;
  if (!fromHash) history.replaceState(null, '', `#work-${id}`);
}
function closeWork() {
  if (viewer.open) viewer.close();
}
viewer.addEventListener('close', () => {
  viewing = '';
  if (location.hash.startsWith('#work-')) history.replaceState(null, '', location.pathname + location.search);
});
$('.wv-x', viewer).addEventListener('click', closeWork);
viewer.addEventListener('click', (e) => { if (e.target === viewer) closeWork(); });
$('[data-discuss-work]', viewer).addEventListener('click', () => {
  st.work = viewing;
  save();
  closeWork();
  openSheet();
});
function fromHash() {
  const m = location.hash.match(/^#work-(w\d+)$/);
  if (m && works.has(m[1])) openWork(m[1], true);
}
addEventListener('hashchange', fromHash);

/* ---------- окно обращения ---------- */
const sheet = $('#book');
const msg = $('.msg', sheet);
const status = $('.status', sheet);
const regen = $('[data-regen]', sheet);
const chWa = $('[data-ch="wa"]', sheet);
const chTg = $('[data-ch="tg"]', sheet);
let dirty = false;
let washMode = false;

function compose() {
  let m = C.message(st, cfg);
  const w = st.work && works.get(st.work);
  if (w) {
    const lines = m.split('\n');
    lines.splice(1, 0, `Хочу обсудить работу из вашего поста: ${w.car ? `${w.car}, ${C.lower(w.ops)}` : C.lower(w.ops)} (${cfg.site.links.vkPost}${w.post}).`);
    m = lines.join('\n');
  }
  return m;
}
function relink() {
  const l = C.links(cfg, msg.value); // текст, который правил человек, уходит как есть
  chWa.href = l.whatsapp;
  chTg.href = l.telegram;
}
function lineHTML(l) {
  let p;
  if (l.status === 'priced') p = `${l.from ? `от${NB}` : ''}${C.rub(l.subtotal)}`;
  else if (l.status === 'unclear') p = 'вне суммы';
  else p = 'цену уточнить';
  const why = l.status !== 'priced' ? `<span class="s-w">${esc(l.why)}</span>` : '';
  let tools = '';
  if (l.unit) tools += `<span class="s-qty"><button type="button" data-qty="${l.id}" data-d="-1" aria-label="Меньше">−</button> <span class="s-q" aria-live="polite">${l.qty}</span> <button type="button" data-qty="${l.id}" data-d="1" aria-label="Больше">+</button> ${esc(C.plural(l.qty, l.unitForms))}</span>`;
  if (byId.get(l.id).detail) tools += `<input type="text" data-detail="${l.id}" value="${esc(l.detail)}" placeholder="Какой элемент" aria-label="Какой элемент оклеить">`;
  tools += `<button type="button" class="s-rm" data-rm="${l.id}">Убрать</button>`;
  return `<li><span class="s-n">${esc(l.name)}</span><span class="s-p">${p}</span>${why}<span class="s-tools">${tools}</span></li>`;
}
function renderSheet() {
  const r = C.compute(st, cfg);
  const washItem = st.items.find((i) => byId.get(i.id).cat === 'wash');
  const onlyWash = r.count > 0 && r.lines.every((l) => byId.get(l.id).cat === 'wash') && !st.work;
  $('#book-h').textContent = onlyWash || (washMode && !r.count) ? 'Запись на мойку "Комплекс"' : `Обращение в${NB}PRESTIGE`;
  const pick = $('.cls-pick', sheet);
  pick.hidden = !(washItem || washMode);
  $$('input[name="cls"]', sheet).forEach((x) => { x.checked = !!washItem && x.value === washItem.id; });
  const ctx = $('.work-ctx', sheet);
  const w = st.work && works.get(st.work);
  ctx.hidden = !w;
  if (w) $('.t', ctx).innerHTML = `${w.car ? `${esc(w.car)}, ${esc(C.lower(w.ops))}` : esc(w.ops)} · <a href="${cfg.site.links.vkPost}${w.post}" target="_blank" rel="noopener">пост${NB}ВК</a>`;
  const sel = $('.sel', sheet);
  const rest = r.lines.filter((l) => byId.get(l.id).cat !== 'wash');
  sel.hidden = !r.count;
  $('.sel-list', sheet).innerHTML = rest.map(lineHTML).join('');
  $('.sel-h', sheet).hidden = !rest.length;
  $('.sel-total', sheet).textContent = C.totalText(r);
  $('[name="model"]', sheet).value = st.model;
  $('[name="time"]', sheet).value = st.time;
  if (!dirty) { msg.value = compose(); regen.hidden = true; }
  else if (msg.value !== compose()) regen.hidden = false;
  relink();
}
function openSheet(opts = {}) {
  washMode = !!opts.wash;
  status.textContent = '';
  renderSheet();
  if (!sheet.open) sheet.showModal();
}
async function copy() {
  try { await navigator.clipboard.writeText(msg.value); return true; }
  catch {
    msg.focus();
    msg.select();
    try { return document.execCommand('copy'); } catch { return false; }
  }
}
sheet.addEventListener('change', (e) => {
  if (e.target.name === 'cls') {
    say(C.describeChanges(C.add(st, cfg, e.target.value), cfg));
    changed();
  }
});
sheet.addEventListener('input', (e) => {
  const t = e.target;
  if (t === msg) { dirty = true; relink(); return; }
  if (t.name === 'model' || t.name === 'time') { st[t.name] = t.value; save(); if (!dirty) { msg.value = compose(); relink(); } else regen.hidden = false; }
  if (t.dataset.detail) { C.setDetail(st, t.dataset.detail, t.value); save(); if (!dirty) { msg.value = compose(); relink(); } else regen.hidden = false; }
});
sheet.addEventListener('click', async (e) => {
  const t = e.target;
  if (t === sheet || t.closest('.sheet-x')) { sheet.close(); return; }
  const q = t.closest('[data-qty]');
  if (q) {
    const it = st.items.find((i) => i.id === q.dataset.qty);
    if (it) C.setQty(st, cfg, it.id, it.qty + Number(q.dataset.d));
    changed();
    $(`[data-qty="${q.dataset.qty}"][data-d="${q.dataset.d}"]`, sheet)?.focus();
    return;
  }
  const rm = t.closest('[data-rm]');
  if (rm) { C.remove(st, rm.dataset.rm); changed(); status.textContent = `Убрано: ${byId.get(rm.dataset.rm).name}.`; return; }
  if (t.closest('[data-drop-work]')) { st.work = ''; changed(); return; }
  if (t.closest('[data-regen]')) { dirty = false; renderSheet(); status.textContent = 'Текст обновлён по выбору.'; return; }
  if (t.closest('[data-copy]')) { status.textContent = (await copy()) ? 'Текст скопирован.' : 'Не получилось скопировать: выделите текст и скопируйте вручную.'; return; }
  const ch = t.closest('[data-ch]');
  if (ch?.dataset.ch === 'wa' || ch?.dataset.ch === 'tg') {
    copy().then((ok) => { if (ok) status.textContent = 'Текст ещё и скопирован: если чат открылся пустым, вставьте его.'; });
  }
  if (ch?.dataset.ch === 'vk') {
    const ok = await copy();
    status.textContent = ok ? 'Текст скопирован. Вставьте его в сообщения сообщества ВК.' : 'Скопируйте текст вручную и вставьте его в сообщения ВК.';
    window.open(cfg.site.links.vkMessages, '_blank', 'noopener');
  }
});

/* ---------- общие действия по клику ---------- */
document.addEventListener('click', (e) => {
  const t = e.target;
  if (sheet.contains(t)) return;
  const add = t.closest('[data-add]');
  if (add) { toggleSvc(add.dataset.add); return; }
  const book = t.closest('[data-book]');
  if (book) {
    e.preventDefault();
    const cls = book.dataset.book;
    const hasWash = st.items.some((i) => byId.get(i.id).cat === 'wash');
    if (cls) C.add(st, cfg, cls);
    else if (!hasWash) C.add(st, cfg, 'wash-x');
    changed();
    if (viewer.open) closeWork();
    openSheet({ wash: true });
    return;
  }
  const disc = t.closest('[data-discuss]');
  if (disc) {
    const task = cfg.tasks.find((x) => x.id === disc.dataset.discuss);
    const ids = [...(task.rows || []), ...(task.lights || []), ...(task.ask || []), ...(task.zones ? [task.zones] : [])];
    if (!st.items.some((i) => ids.includes(i.id)) && !st.question) st.question = task.question;
    save();
    openSheet();
    return;
  }
  const wk = t.closest('[data-work]');
  if (wk) { e.preventDefault(); openWork(wk.dataset.work); return; }
  if (t.closest('[data-open-sheet]')) { openSheet(); }
});
sheet.addEventListener('close', () => { washMode = false; });

/* ---------- проявление заголовков разделов (только при разрешённом движении) ---------- */
if (root.classList.contains('intro') && 'IntersectionObserver' in window) {
  const io = new IntersectionObserver((ens) => ens.forEach((en) => {
    if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
  }), { rootMargin: '0px 0px -8% 0px' });
  $$('.sec h2').forEach((h) => {
    if (h.getBoundingClientRect().top > innerHeight) { h.classList.add('reveal'); io.observe(h); }
  });
}

/* ---------- глубина обложки: деталь и общий план смещаются друг относительно друга ---------- */
(function depth() {
  if (!root.classList.contains('intro')) return;
  const conn = navigator.connection;
  if ((conn && conn.saveData) || (navigator.hardwareConcurrency || 4) <= 2) return;
  const cover = $('#cover');
  const dt = $('.cv-dt', cover);
  const ov = $('.cv-ov', cover);
  const desk = matchMedia('(min-width: 1024px) and (hover: hover) and (pointer: fine)');
  let tx = 0, ty = 0, cx = 0, cy = 0, raf = 0, on = false;
  function reset() { dt.style.transform = ''; ov.style.transform = ''; cx = cy = tx = ty = 0; }
  function frame() {
    raf = 0;
    if (!on) return;
    if (desk.matches) {
      cx += (tx - cx) * 0.075;
      cy += (ty - cy) * 0.075;
      dt.style.transform = `translate3d(${(-cx * 12).toFixed(2)}px, ${(-cy * 7).toFixed(2)}px, 0)`;
      ov.style.transform = `translate3d(${(cx * 9).toFixed(2)}px, ${(cy * 6).toFixed(2)}px, 0)`;
      if (Math.abs(tx - cx) > 0.002 || Math.abs(ty - cy) > 0.002) raf = requestAnimationFrame(frame);
    } else {
      const y = Math.min(Math.max(scrollY, 0), cover.offsetHeight);
      dt.style.transform = `translate3d(0, ${(y * 0.12).toFixed(1)}px, 0)`;
    }
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
  function probe(done) {
    let n = 0, t0 = 0, slow = 0, prev = 0;
    function f(t) {
      if (!t0) t0 = t;
      if (prev && t - prev > 34) slow++;
      prev = t;
      if (++n < 30) requestAnimationFrame(f);
      else done((t - t0) / (n - 1) < 28 && slow < 8);
    }
    requestAnimationFrame(f);
  }
  setTimeout(() => probe((ok) => {
    if (!ok) return;
    on = true;
    cover.addEventListener('pointermove', (e) => {
      if (!desk.matches || e.pointerType !== 'mouse') return;
      const r = cover.getBoundingClientRect();
      tx = ((e.clientX - r.left) / r.width - 0.5) * 2;
      ty = ((e.clientY - r.top) / r.height - 0.5) * 2;
      kick();
    });
    cover.addEventListener('pointerleave', () => { tx = ty = 0; kick(); });
    addEventListener('scroll', () => { if (!desk.matches) kick(); }, { passive: true });
    desk.addEventListener('change', () => { reset(); kick(); });
    root.classList.add('depth-on');
  }), 1400);
})();

/* ---------- старт ---------- */
syncUI();
fromHash();

})();