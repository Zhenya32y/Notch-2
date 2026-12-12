import { SectionInfo } from '../types/quiz';

export const SECTIONS: SectionInfo[] = [
  { id: 1, title: 'Термины. Определения. Основные понятия', questionCount: 11, shortTag: 'Основные понятия' },
  { id: 2, title: 'Номинальные напряжения электрических сетей', questionCount: 15, shortTag: 'Номинальные напряжения' },
  { id: 3, title: 'Категории электроприемников по надежности электроснабжения', questionCount: 15, shortTag: 'Категории надежности' },
  { id: 4, title: 'Влияние качества электроэнергии на работу электроприемников', questionCount: 15, shortTag: 'Влияние КЭ на работу ЭП' },
  { id: 5, title: 'Показатели качества электроэнергии', questionCount: 17, shortTag: 'Показатели КЭ' },
  { id: 6, title: 'Взаимосвязь балансов активной и реактивной мощности с частотой и напряжением', questionCount: 25, shortTag: 'Балансы P и Q, f и U' },
  { id: 7, title: 'Моменты электрических машин', questionCount: 10, shortTag: 'Моменты эл. машин' },
  { id: 8, title: 'Режимы работы электрических станций в суточных графиках нагрузки', questionCount: 13, shortTag: 'Режимы станций' },
  { id: 9, title: 'Формирование балансов мощности', questionCount: 15, shortTag: 'Формирование балансов' },
  { id: 10, title: 'Регулирование напряжения в электрических сетях', questionCount: 25, shortTag: 'Регулирование напряжения' },
  { id: 11, title: 'Средства регулирования напряжения', questionCount: 25, shortTag: 'Средства регулирования U' },
  { id: 12, title: 'Конфигурации типовых графиков нагрузки', questionCount: 9, shortTag: 'Конфигурации графиков' },
  { id: 13, title: 'Коэффициент участия в максимуме', questionCount: 7, shortTag: 'Коэффициент участия' },
  { id: 14, title: 'Показатели графиков нагрузки', questionCount: 17, shortTag: 'Показатели графиков' },
  { id: 15, title: 'Факторы, влияющие на конфигурацию графиков нагрузки', questionCount: 22, shortTag: 'Факторы графиков' },
  { id: 16, title: 'Коэффициенты мощности для различных потребителей', questionCount: 12, shortTag: 'Коэффициенты мощности' },
  { id: 17, title: 'P-Q-диаграмма генератора', questionCount: 13, shortTag: 'P-Q-диаграмма' },
  { id: 18, title: 'Влияние компенсирующих устройств на параметры режима', questionCount: 32, shortTag: 'Влияние КУ на режим' },
  { id: 19, title: 'Компенсирующие устройства', questionCount: 14, shortTag: 'Виды КУ' },
  { id: 20, title: 'Компенсация реактивной мощности', questionCount: 14, shortTag: 'Компенсация Q' },
  { id: 21, title: 'Потери электроэнергии в электрических сетях России', questionCount: 11, shortTag: 'Потери ЭЭ в России' },
  { id: 22, title: 'Структура фактических потерь электроэнергии в сетях', questionCount: 20, shortTag: 'Структура потерь' },
  { id: 23, title: 'Классификация потерь электроэнергии', questionCount: 13, shortTag: 'Классификация потерь' },
  { id: 24, title: 'Факторы, влияющие на потери электроэнергии', questionCount: 19, shortTag: 'Факторы потерь' },
  { id: 25, title: 'Понятия «время наибольших потерь» и «число часов использования наибольшей нагрузки»', questionCount: 16, shortTag: 'Величины τ и Tнб' },
  { id: 26, title: 'Мероприятия по снижению потерь электроэнергии', questionCount: 12, shortTag: 'Снижение потерь' },
];

export const TEST3_SECTIONS: SectionInfo[] = [
  { id: 101, testPart: 3, title: 'Основы воздушных линий: устройство, пролёты и габариты', questionCount: 17, shortTag: 'Основы ВЛ и габариты' },
  { id: 102, testPart: 3, title: 'Провода ВЛ: маркировка, расщепление и транспозиция фаз', questionCount: 19, shortTag: 'Провода АС, СИП, транспозиция' },
  { id: 103, testPart: 3, title: 'Компактные и высокотемпературные провода', questionCount: 40, shortTag: 'Компактные и ВТ-провода' },
  { id: 104, testPart: 3, title: 'Грозозащитные тросы', questionCount: 8, shortTag: 'Грозозащитные тросы' },
  { id: 105, testPart: 3, title: 'Изоляторы, подвески и линейная арматура', questionCount: 24, shortTag: 'Изоляторы и арматура' },
  { id: 106, testPart: 3, title: 'Опоры ВЛ и фундаменты', questionCount: 27, shortTag: 'Опоры и фундаменты' },
  { id: 107, testPart: 3, title: 'Климатические воздействия и колебания проводов', questionCount: 18, shortTag: 'Климат, гололёд и вибрация' },
  { id: 108, testPart: 3, title: 'Кабели: конструкция, маркировка и распознавание элементов', questionCount: 86, shortTag: 'Кабели и распознавание' },
  { id: 109, testPart: 3, title: 'Кабельная арматура и тепловой режим КЛ', questionCount: 8, shortTag: 'Арматура и тепловой режим КЛ' },
  { id: 110, testPart: 3, title: 'Электрические параметры линий, схемы замещения и трансформаторы', questionCount: 10, shortTag: 'Параметры ЛЭП и схемы' },
];

export const TEST3_V2_SECTIONS: SectionInfo[] = [
  { id: 201, testPart: 4, title: 'Основы воздушных линий: определения, габарит и пролёт', questionCount: 7, shortTag: 'Основы ВЛ и габариты' },
  { id: 202, testPart: 4, title: 'Опоры ВЛ: типы, схемы проводов, траверсы и фундаменты', questionCount: 19, shortTag: 'Опоры и траверсы ВЛ' },
  { id: 203, testPart: 4, title: 'Провода ВЛ, марки АС и расщепление фаз', questionCount: 21, shortTag: 'Провода АС и расщепление' },
  { id: 204, testPart: 4, title: 'Грозозащитные тросы, изоляторы и транспозиция', questionCount: 3, shortTag: 'Тросы, изоляторы, транспозиция' },
  { id: 205, testPart: 4, title: 'Силовые кабели: конструкции, изоляция и элементы по рисункам', questionCount: 12, shortTag: 'Кабели и конструкции' },
];

export const ALL_SECTIONS: SectionInfo[] = [
  ...SECTIONS,
  ...TEST3_SECTIONS,
  ...TEST3_V2_SECTIONS,
];

