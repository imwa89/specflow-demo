
/* SpecFlow: offline demo data, not a quotation or engineering selection. All
   SF-* codes are internal demo IDs. Example prices/rates are not vendor offers. */
(function (root) {
  'use strict';
  const lines = [
    // internal code, display name, category, unit, example unit purchase price in RUB
    ['PLC-01', 'Программируемый контроллер',             'Управление',         'шт.',    31500],
    ['DI-16',  'Модуль дискретного ввода, 16 каналов',   'Ввод-вывод',         'шт.',    11900],
    ['DO-08',  'Модуль дискретного вывода, 8 каналов',   'Ввод-вывод',         'шт.',    12800],
    ['AI-04',  'Модуль аналогового ввода, 4 канала',     'Ввод-вывод',         'шт.',    15600],
    ['AO-02',  'Модуль аналогового вывода, 2 канала',    'Ввод-вывод',         'шт.',    10800],
    ['HMI-01', 'Панель оператора',                      'Управление',         'шт.',    18800],
    ['DRV-01', 'Преобразователь частоты',               'Привод',             'шт.',    28000],
    ['K-01',   'Контактор силовой',                     'Коммутация',         'шт.',     3500],
    ['KA-01',  'Промежуточное реле с колодкой',         'Коммутация',         'шт.',      730],
    ['QF-01',  'Автоматический выключатель',            'Защита',             'шт.',     1550],
    ['PS-24',  'Блок питания цепей управления, 24 В',   'Питание',            'шт.',     4900],
    ['SW-01',  'Промышленный Ethernet-коммутатор',      'Связь',              'шт.',     6800],
    ['GW-01',  'Шлюз Ethernet / RS-485',                'Связь',              'шт.',     9700],
    ['ENC-01', 'Корпус шкафа с монтажной панелью',      'Корпус',             'шт.',    17800],
    ['TR-35',  'Монтажная DIN-рейка',                   'Монтаж',             'м',        290],
    ['DUCT',   'Перфорированный короб',                 'Монтаж',             'м',        310],
    ['XT-01',  'Проходная клемма',                      'Монтаж',             'шт.',       82],
    ['WIRE',   'Провод монтажный',                      'Монтаж',             'м',         41],
    ['IND-01', 'Сигнальная лампа',                      'Органы управления',  'шт.',      410],
    ['SEL-01', 'Переключатель режима',                  'Органы управления',  'шт.',      870],
  ];
  const catalog = lines.map(([code, name, category, unit, price]) => {
    const id = 'cat-' + code.toLowerCase();
    return { id, _id: id, sku: 'SF-' + code, name, brand: 'Без привязки', category, unit, price };
  });
  const byCode = Object.fromEntries(catalog.map(item => [item.sku.slice(3), item]));
  const laborTypes = [
    ['eng', 'Подготовка схем и спецификации', 1400],
    ['asm', 'Сборка и расключение шкафа', 1000],
    ['plc', 'Программирование ПЛК и панели', 1600],
    ['qa',  'Стендовая проверка и маркировка', 1200],
  ];
  const disclaimer = 'Демонстрационные цены и состав для оценки бюджета. Артикулы SF внутренние. Номиналы, совместимость и комплектность проверяет проектировщик; прайс и налоги задаёт составитель.';
  function template(id, name, description, quantities, hours) {
    return {
      id, name, description, notes: disclaimer,
      rows: quantities.map(([key, qty]) => {
        const item = byCode[key];
        if (!item) throw new Error('Неизвестный код каталога: ' + key);
        return { ...item, id: id + '-' + key.toLowerCase(), catalogId: item.id, qty, discount: 0 };
      }),
      labor: laborTypes.map(([key, name, rate], i) => ({ id: id + '-' + key, name, hours: hours[i], rate })).filter(item => item.hours > 0),
    };
  }
  const templates = [
    template('pump', 'Шкаф управления двумя насосами', 'Две насосные линии с ПЧ, панель оператора и сигналы состояния. Учебная комплектация.',
      [['ENC-01',1],['PLC-01',1],['HMI-01',1],['DRV-01',2],['PS-24',1],['QF-01',3],['KA-01',4],['SEL-01',2],['IND-01',4],['XT-01',32],['TR-35',2],['DUCT',4],['WIRE',65]], [8,16,8,4]),
    template('air', 'Шкаф приточной вентиляции', 'Вентилятор с ПЧ, аналоговые датчики и клапан. Учебная комплектация.',
      [['ENC-01',1],['PLC-01',1],['HMI-01',1],['AI-04',1],['AO-02',1],['DRV-01',1],['PS-24',1],['QF-01',3],['KA-01',4],['SEL-01',1],['IND-01',3],['XT-01',40],['TR-35',2.5],['DUCT',4],['WIRE',80]], [10,18,12,5]),
    template('io', 'Шкаф ПЛК и ввода-вывода', 'Контроллер, модули сигналов и подключение к сети. Учебная комплектация.',
      [['ENC-01',1],['PLC-01',1],['DI-16',1],['DO-08',1],['AI-04',1],['PS-24',1],['SW-01',1],['QF-01',2],['XT-01',48],['TR-35',2],['DUCT',4],['WIRE',60]], [6,12,4,3]),
  ];
  const first = templates[0];
  const project = {
    id: 'specflow-demo-001', name: first.name, client: 'Демо-заказчик',
    rows: first.rows.map(r => ({ ...r })), labor: first.labor.map(r => ({ ...r })),
    overheadPct: 5, markupPct: 20, vatPct: 0, notes: disclaimer,
  };
  const data = { catalog, project, templates };
  root.SpecSeed = data;
  if (typeof module !== 'undefined' && module.exports) module.exports = data;
})(typeof globalThis !== 'undefined' ? globalThis : this);
